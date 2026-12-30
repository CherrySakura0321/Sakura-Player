<script setup lang="ts">
defineProps<{ season: string }>();
const petalGradient = useId();
</script>

<template>
  <div class="annual-season absolute inset-0 overflow-hidden" :class="season">
    <template v-if="season === 'summer'">
      <div class="sun" />
      <svg class="waves" viewBox="0 0 1200 240" preserveAspectRatio="none">
        <path
          v-for="n in 8"
          :key="n"
          :transform="'translate(0 ' + n * 21 + ')'"
          d="M-80 22 Q100 -24 260 12 T600 12 T940 12 T1280 12 V240 H-80 Z"
          fill="currentColor"
          fill-opacity=".045"
          stroke="currentColor"
          stroke-opacity=".27"
        />
      </svg>
    </template>
    <template v-else>
      <svg v-if="season === 'spring'" width="0" height="0" class="absolute">
        <defs>
          <linearGradient :id="petalGradient" x1="0%" y1="0%" x2="70%" y2="100%">
            <stop stop-color="#fffafd" />
            <stop offset=".55" stop-color="currentColor" />
            <stop offset="1" stop-color="#ff87ad" />
          </linearGradient>
        </defs>
      </svg>
      <svg
        v-for="n in 20"
        :key="n"
        class="fragment"
        viewBox="-30 -30 60 60"
        :style="{
          left: (n % 2 ? 0 : 76) + ((n * 13) % 24) + '%',
          top: season === 'spring' ? ((n * 37) % 66) + 4 + '%' : ((n * 37) % 81) + 11 + '%',
          width: 1.2 + ((n * 7) % 11) * 0.34 + 'vw',
          opacity: 0.2 + (n % 4) * 0.12,
          animationDelay: -(n % 5) + 's',
          '--angle': n * 97 + 'deg',
          '--fall-time': 12 + (n % 7) + 's',
        }"
      >
        <path
          v-if="season === 'spring'"
          :fill="'url(#' + petalGradient + ')'"
          d="M0 26 C-8 18 -26 0 -17 -18 Q-11 -29 -4 -24 L0 -18 L4 -24 Q12 -29 17 -17 C24 2 11 19 0 26Z"
        />
        <g v-else-if="season === 'autumn'">
          <path
            d="M0 -29 L8 -10 L13 -15 L12 -5 L26 -9 L20 5 L27 7 L5 16 L0 13 L-5 16 L-27 7 L-20 5 L-26 -9 L-12 -5 L-13 -15 L-8 -10Z"
            fill="currentColor"
          />
          <path
            d="M0 28 V-15 M-15 0 L0 12 L15 0"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
        </g>
        <g v-else fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
          <path
            v-for="i in 6"
            :key="i"
            :transform="'rotate(' + i * 60 + ')'"
            d="M0 0 V-27 M-7 -20 L0 -13 L7 -20"
          />
        </g>
      </svg>
    </template>
  </div>
</template>

<style>
.annual-season {
  color: var(--petal);
}
.annual-season .fragment {
  position: absolute;
  rotate: var(--angle);
}
.annual-season.spring .fragment {
  --fall: annual-petal var(--fall-time) linear both;
  rotate: none;
  transform: rotate(var(--angle));
}
.annual-season .sun {
  position: absolute;
  right: 10%;
  top: 16%;
  width: 14vw;
  aspect-ratio: 1;
  border-radius: 50%;
  background: linear-gradient(#fff8bd, #ffc36788);
  box-shadow: 0 0 8vw #fff5925c;
}
.annual-season .waves {
  position: absolute;
  bottom: -6%;
  left: -10%;
  width: 120%;
  height: 27%;
}
@media (prefers-reduced-motion: no-preference) {
  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"]) .annual-season .fragment {
    animation: var(--fall, annual-fall 14s ease-in-out both);
  }
  html:not([data-reduced-motion]):not([data-theme-visibility="hidden"]) .annual-season .waves {
    animation: annual-wave 12s ease-in-out both;
  }
}
@keyframes annual-petal {
  from {
    transform: translate(-1vw, -3vh) rotate(var(--angle));
  }
  25% {
    transform: translate(1.8vw, 4vh) rotate(calc(var(--angle) + 36deg)) scaleX(0.6);
  }
  50% {
    transform: translate(0, 11vh) rotate(calc(var(--angle) + 12deg)) scaleX(-0.94);
  }
  75% {
    transform: translate(-1.4vw, 18vh) rotate(calc(var(--angle) - 23deg)) scaleX(-0.42);
  }
  to {
    transform: translate(1vw, 25vh) rotate(calc(var(--angle) + 27deg));
  }
}
@keyframes annual-fall {
  from {
    transform: translate(0, -3vh);
  }
  to {
    transform: translate(2vw, 11vh) rotate(90deg);
  }
}
@keyframes annual-wave {
  0%,
  100% {
    transform: translate(-4%, 1vh);
  }
  50% {
    transform: translate(5%, -2vh);
  }
}
</style>
