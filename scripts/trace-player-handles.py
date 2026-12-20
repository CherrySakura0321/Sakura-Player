"""在 64 位 Windows 上按类型采样播放器主进程，Ctrl+C 或进程退出即停止

python scripts/trace-player-handles.py 12345 > handles.csv
"""

import argparse
import csv
import ctypes as ct
import sys
from collections import Counter
from datetime import datetime

WAIT_TIMEOUT = 258
OBJECT_TYPES_INFORMATION = 3
PROCESS_HANDLE_INFORMATION = 51


class HandleEntry(ct.Structure):
    """PROCESS_HANDLE_TABLE_ENTRY_INFO，指针大小随采样器位数变化"""

    _fields_ = [
        ("handle", ct.c_size_t),
        ("references", ct.c_size_t),
        ("pointers", ct.c_size_t),
        ("access", ct.c_uint32),
        ("type_index", ct.c_uint32),
        ("attributes", ct.c_uint32),
        ("reserved", ct.c_uint32),
    ]


def query(function, *args):
    """按内核要求的长度重新分配缓冲区，允许两次查询间句柄数量变化
    @param function - 返回 NTSTATUS 的查询函数
    @param args - 缓冲区之前的查询参数
    @returns 查询成功后的数据缓冲区
    """
    size = 65536
    needed = ct.c_uint32()
    while True:
        data = ct.create_string_buffer(size)
        status = function(*args, data, size, ct.byref(needed)) & 0xFFFFFFFF
        if status == 0:
            return data
        if status not in (0xC0000004, 0xC0000023):
            raise OSError(f"{function.__name__} NTSTATUS 0x{status:08X}")
        size = max(size * 2, needed.value)


def object_types():
    """从当前系统读取类型编号，不复制播放器的文件或套接字句柄
    @returns 类型编号到内核对象类型名的映射
    """
    # ObjectTypesInformation 中的类型名紧随 64 位 OBJECT_TYPE_INFORMATION
    data = query(ct.windll.ntdll.NtQueryObject, None, OBJECT_TYPES_INFORMATION)
    offset = 8
    names = {}
    for _ in range(ct.c_uint32.from_buffer(data).value):
        length, capacity = (ct.c_uint16 * 2).from_buffer(data, offset)
        index = ct.c_ubyte.from_buffer(data, offset + 90).value
        offset += 104
        if length > capacity or offset + capacity > len(data):
            raise ValueError("无法识别系统对象类型表")
        names[index] = data[offset : offset + length].decode("utf-16-le")
        offset += (capacity + 7) & ~7
    return names


def snapshot(process, names):
    """从单次进程快照统计句柄，避免逐项查询时的句柄复用
    @param process - 当前采样的进程句柄
    @param names - 本次启动的系统类型表
    @returns 按类型统计的句柄数量
    """
    # ProcessHandleInformation 的前两个字段分别为句柄数量和保留位
    data = query(ct.windll.ntdll.NtQueryInformationProcess, process, PROCESS_HANDLE_INFORMATION)
    count = ct.c_size_t.from_buffer(data).value
    entries = (HandleEntry * count).from_buffer(data, 16)
    return Counter(names.get(entry.type_index, "Unknown") for entry in entries)


def main():
    """保持同一个进程引用，避免进程退出后采到复用该 PID 的其他程序"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pid", type=int, help="Argus 中浏览器进程的 PID")
    args = parser.parse_args()
    if sys.platform != "win32" or ct.sizeof(ct.c_void_p) != 8:
        parser.error("请使用 64 位 Windows Python")
    if not 0 < args.pid <= 0xFFFFFFFF:
        parser.error("PID 超出范围")
    kernel = ct.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = (ct.c_uint32, ct.c_int, ct.c_uint32)
    kernel.OpenProcess.restype = ct.c_void_p
    names = object_types()
    # PROCESS_QUERY_INFORMATION | SYNCHRONIZE
    process = ct.c_void_p(kernel.OpenProcess(0x0400 | 0x100000, False, args.pid))
    if not process:
        raise ct.WinError(ct.get_last_error())
    try:
        writer = csv.writer(sys.stdout, lineterminator="\n")
        columns = sorted(names.values()) + ["Unknown"]
        writer.writerow(["time", "pid", "total", "delta", "GDI", "USER", *columns])
        initial = None
        delay = 0
        while kernel.WaitForSingleObject(process, delay) == WAIT_TIMEOUT:
            try:
                counts = snapshot(process, names)
            except OSError:
                if kernel.WaitForSingleObject(process, 0) == 0:
                    break
                raise
            total = sum(counts.values())
            if initial is None:
                initial = total
            gui = [ct.windll.user32.GetGuiResources(process, kind) for kind in (0, 1)]
            writer.writerow(
                [
                    datetime.now().isoformat(timespec="seconds"),
                    args.pid,
                    total,
                    total - initial,
                    *gui,
                    *(counts[name] for name in columns),
                ]
            )
            sys.stdout.flush()
            delay = 5000
    except KeyboardInterrupt:
        pass
    finally:
        kernel.CloseHandle(process)


if __name__ == "__main__":
    main()
