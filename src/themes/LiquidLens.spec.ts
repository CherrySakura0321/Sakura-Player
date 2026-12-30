import { mount } from "@vue/test-utils";
import { nextTick, shallowRef } from "vue";
import { expect, it, vi } from "vitest";
import LiquidLens from "./LiquidLens.vue";
import * as material from "./material";

it("隐藏时移除玻璃滤镜，重开复用同尺寸位移图，几何和精度变化后重新生成", async () => {
  let resize: ResizeObserverCallback;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      /**
       * 保存镜片的尺寸监听，测试中手动触发
       * @param callback - 尺寸变化回调
       */
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const bake = vi.spyOn(material, "bakeLensMap").mockImplementation((width, height) => ({
    width,
    height,
    bevel: 1,
    maxScale: 1,
    url: "data:image/png;base64,AA==",
  }));
  const context = shallowRef({ visible: true, tier: "refraction", high: true, refraction: 100 });
  const wrapper = mount(LiquidLens, {
    attachTo: document.body,
    props: { priority: true },
    global: { provide: { [material.materialKey]: context } },
  });
  try {
    const surface = wrapper.get(".liquid-lens").element as HTMLElement;
    Object.defineProperties(surface, {
      clientWidth: { value: 200, configurable: true },
      clientHeight: { value: 48 },
    });
    /**
     * 重新显示并模拟浏览器首次尺寸通知
     * @param radius - 当前镜片的圆角像素值
     */
    const reopen = async (radius = 0) => {
      await wrapper.setProps({ inactive: true });
      expect(wrapper.find("filter").exists()).toBe(false);
      await wrapper.setProps({ inactive: false });
      surface.style.borderTopLeftRadius = `${radius}px`;
      resize([], {} as ResizeObserver);
      await nextTick();
      expect(wrapper.find("filter").exists()).toBe(true);
    };
    await reopen();
    await reopen();
    expect(bake).toHaveBeenCalledTimes(1);
    Object.defineProperty(surface, "clientWidth", { value: 220 });
    await reopen();
    expect(bake).toHaveBeenCalledTimes(2);
    await reopen(12);
    expect(bake).toHaveBeenLastCalledWith(220, 48, 12, true);
    context.value = { ...context.value, high: false };
    await reopen(12);
    expect(bake).toHaveBeenCalledTimes(4);
    expect(bake).toHaveBeenLastCalledWith(220, 48, 12, false);
    expect(disconnect).toHaveBeenCalled();
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
