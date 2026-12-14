<script setup lang="ts">
import { useId } from 'vue'

type Part = 'chip' | 'crystal' | 'reset' | 'swd' | 'led'
defineProps<{ lit: boolean }>()
const emit = defineEmits<{ select: [part: Part] }>()

// Vue assigns the same instance ID during server rendering and hydration.
const prefix = `bluepill-${useId()}-`
const id = (name: string) => prefix + name
const refTo = (name: string) => `#${id(name)}`
const paint = (name: string) => `url(${refTo(name)})`

const headers = [
  'G G 3.3 R B11 B10 B1 B0 A7 A6 A5 A4 A3 A2 A1 A0 C15 C14 C13 VB'.split(' '),
  'B12 B13 B14 B15 A8 A9 A10 A11 A12 A15 B3 B4 B5 B6 B7 B8 B9 5V G 3.3'.split(' '),
]
const swd = ['GND', 'CLK', 'DIO', '3V3']
const targets = [
  { part: 'chip', name: 'STM32F103C8T6 主控芯片', x: 552, y: 250, w: 212, h: 212, r: 9, angle: 45 },
  { part: 'crystal', name: '8 MHz 主晶振', x: 763, y: 250, w: 126, h: 258, r: 60 },
  { part: 'reset', name: 'RESET 复位键', x: 276, y: 331, w: 134, h: 129, r: 18 },
  { part: 'swd', name: 'SWD 调试接口', x: 1067, y: 250, w: 209, h: 220, r: 9 },
  { part: 'led', name: 'PC13 板载 LED', x: 917, y: 167, w: 88, h: 112, r: 14 },
] as const

// Equally spaced colour stops across folded, brushed and plated surfaces.
const materials = {
  tin: ['#526372', '#e6e9ea', '#fffef6', '#adb8bf', '#647481', '#ced2cf', '#fafbf7', '#84929c'],
  gold: ['#76420a', '#e9a643', '#fff5b5', '#ffda75', '#b3751a', '#743c07'],
  lead: ['#8b96a0', '#f9faf6', '#c0c9cf', '#5e6875', '#9eaebd', '#edf1ef', '#788596'],
  ceramic: ['#83634b', '#d0a57c', '#e5c09a', '#c69565', '#866448'],
  amber: ['#ffe990', '#ffce38', '#f7b20c', '#e79806', '#ffd144', '#bf6907'],
  plastic: ['#5a6370', '#292e36', '#171c23', '#373d44', '#0d1219'],
  chrome: ['#8495a2', '#eff4f5', '#b8c3c9', '#f9f7f1', '#a6b3bf', '#eef1ee', '#83909e'],
}
const vias = [
  [53,117],[78,125],[158,104],[175,147],[176,359],[135,384],[58,383],
  [207,241],[348,176],[352,240],[371,271],[377,387],[398,102],[409,174],
  [449,131],[451,368],[480,100],[510,393],[573,101],[613,391],[649,117],
  [679,164],[659,355],[693,320],[706,106],[699,395],[795,107],[818,385],
  [842,209],[840,368],[874,100],[907,246],[956,227],[959,379],[1016,106],[1025,399],
]
// Local coordinates are the centre, rotation, and optional resistor code.
const passives: [number, number, number, string?][] = [
  [106,117,0,'152'],[149,129,90],[108,381,0],[153,374,90,'103'],
  [177,198,90,'223'],[177,301,90,'223'],[236,247,0,'104'],[309,247,0,'104'],
  [372,122,90],[375,194,90,'103'],[375,324,90],[410,383,0,'103'],
  [424,113,0],[454,166,135],[634,143,45],[664,386,0],[645,342,45],
  [453,334,45],[495,377,45],[718,130,135],[718,368,45],
  [851,135,90],[851,182,90,'511'],[852,331,90,'511'],[852,381,90],
  [903,272,0],[947,271,0],[992,113,0],[996,386,0,'102'],
]
const routes = [
  'M62 36v53l28 28h57l34 34v41 M114 36v50l13 13h35l29 29v59',
  'M166 36v44l28 28h69l41 41v56l42 42h36l33 33 M218 36v54l16 16h55l30 30v59l42 42h41l24 24',
  'M270 36v44l24 24h32l42 42h25l44 44 M322 36v55l44 44h32l47 47',
  'M374 36v66l14 14h18l47 47 M426 36v65l54 54 M478 36v64l26 26v30',
  'M530 36v84l-38 38 M582 36v59l-14 14v32 M634 36v53l-27 27v53',
  'M686 36v61l-57 57 M738 36v52l-26 26h-25l-49 49 M790 36v40l-25 25h-42l-73 73',
  'M842 36v43l-34 34v43l-33 33 M894 36v44l-39 39v77l-28 28 M946 36v51l-29 29v49',
  'M998 36v43l-37 37v55l-21 21h-59l-32 32 M1050 36v60l-24 24h-41l-22 22v61l-27 27h-58',
  'M62 460v-70l27-27h46l33-33 M114 460v-53l22-22h30l27-27v-48l-42-42h-40',
  'M166 460v-47l35-35h36 M218 460v-46l26-26h39l20-20 M270 460v-53l31-31h56l46-46v-29l29-29',
  'M322 460v-55l17-17h25l48-48v-33l25-25 M374 460v-63l49-49v-35l25-25',
  'M426 460v-82l32-32v-55 M478 460v-79l24-24v-61 M530 460v-72l-51-51',
  'M582 460v-62l28-28v-58 M634 460v-63l-16-16v-39l39-39 M686 460v-83l-32-32v-27',
  'M738 460v-63l-53-53v-51l-43-43 M790 460v-74l-43-43v-42l-32-32h-83',
  'M842 460v-56l-18-18v-69l-39-39H684l-35-35 M894 460v-43l-40-40v-53l-59-59h-98l-32-32',
  'M946 460v-47l-32-32v-53 M998 460v-52l-38-38v-62l-20-20h-54 M1050 460v-78l-54-54',
  'M115 224h48l34-34v-42l29-29h67 M115 237h47l45-45v-36l24-24h62',
  'M115 251h48l39 39v41h75 M277 331v-34l41-41h56l29-29h49 M283 331l49 49h18l48-48v-32l32-32',
  'M658 197h60l28-28h45 M659 207h61l28-28h47 M651 295h42l22 22h29',
  'M1032 172h-43l-31 31h-42 M1032 224h-48l-18 18H823l-31-31h-54l-22 22h-74',
  'M1032 276h-53l-24-24H826l-31-31h-51l-22 22h-68 M1032 328h-49l-29-29h-51l-24 24',
].join(' ')
</script>

<template>
  <svg class="blue-pill" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1175 500"
    role="group" aria-label="Blue Pill 开发板，选择元件查看说明" font-family="Arial, 'Liberation Sans', sans-serif" text-anchor="middle">
    <defs>
      <linearGradient :id="id('pcb')" x2=".28" y2="1">
        <stop stop-color="#2386bf"/><stop offset=".19" stop-color="#0965aa"/>
        <stop offset=".52" stop-color="#07529a"/><stop offset=".8" stop-color="#084989"/><stop offset="1" stop-color="#06366a"/>
      </linearGradient>
      <linearGradient :id="id('mould')" x2="1" y2=".7">
        <stop stop-color="#444950"/><stop offset=".38" stop-color="#272b31"/><stop offset="1" stop-color="#171a20"/>
      </linearGradient>
      <linearGradient :id="id('quartz')" x2="1" y2=".55">
        <stop stop-color="#b8c5ce"/><stop offset=".19" stop-color="#ffffff"/><stop offset=".49" stop-color="#d4dbde"/>
        <stop offset=".8" stop-color="#aab5bd"/><stop offset="1" stop-color="#e3e7e7"/>
      </linearGradient>
      <linearGradient v-for="(colors, name) in materials" :id="id(name)" :key="name" x2="0" y2="1">
        <stop v-for="(color, i) in colors" :key="i" :offset="i / (colors.length - 1)" :stop-color="color"/>
      </linearGradient>
      <radialGradient :id="id('button')" cx=".34" cy=".25" r=".76">
        <stop stop-color="#626971"/><stop offset=".62" stop-color="#393f47"/><stop offset=".92" stop-color="#24282f"/><stop offset="1" stop-color="#0c1016"/>
      </radialGradient>
      <radialGradient :id="id('green')">
        <stop stop-color="#faffd9"/><stop offset=".13" stop-color="#c2ff83"/><stop offset=".25" stop-color="#64ff36" stop-opacity=".94"/>
        <stop offset=".46" stop-color="#35ff44" stop-opacity=".51"/><stop offset="1" stop-color="#1bff77" stop-opacity="0"/>
      </radialGradient>
      <radialGradient :id="id('red')">
        <stop stop-color="#fff9c9"/><stop offset=".16" stop-color="#ffad65"/><stop offset=".32" stop-color="#ff3d1c" stop-opacity=".84"/>
        <stop offset="1" stop-color="#ff2a19" stop-opacity="0"/>
      </radialGradient>
      <pattern :id="id('grain')" width="9" height="7" patternUnits="userSpaceOnUse">
        <path d="M0 1h2m3 3h1m1-3h1M2 6h1" stroke="#fff" stroke-opacity=".09"/>
        <path d="M3 2h1M0 4h1m5 2h2" stroke="#000" stroke-opacity=".14"/>
      </pattern>
      <g :id="id('hole')">
        <circle r="19.7" fill="#052f59"/><circle r="18.2" :fill="paint('tin')"/>
        <circle r="15" fill="none" stroke="#fff6c5" stroke-opacity=".63" stroke-width="1.5"/>
        <circle r="11.4" fill="#534431"/><circle cy=".8" r="10.2" fill="#03101d"/>
        <path d="M-9 4Q0 14 9 4" fill="none" stroke="#79909c" stroke-width="1.6"/>
      </g>
      <g :id="id('via')">
        <circle r="5.6" fill="#0c4578" stroke="#6ab0d0" stroke-width="1.3"/><circle r="2.8" fill="#001f42"/>
      </g>
      <g :id="id('foot')">
        <rect x="-4.4" y="-109" width="8.8" height="31" rx="2" fill="#122939"/>
        <rect x="-3.9" y="-108" width="7.8" height="28" rx="1.7" :fill="paint('lead')"/>
        <path d="M-2.7-106v21" stroke="#ffffef" stroke-width="1.2" opacity=".75"/>
      </g>
      <g :id="id('pad')">
        <rect x="-20" y="-10" width="41" height="22" rx="4" fill="#011d34" opacity=".73"/>
        <rect x="-19" y="-10" width="38" height="19" rx="3" :fill="paint('tin')"/>
      </g>
      <g :id="id('post')">
        <rect x="-10" y="-10" width="20" height="20" rx="1" :fill="paint('gold')" stroke="#5d3907"/>
        <rect x="-6" y="-6" width="12" height="12" fill="#fff2a4"/>
      </g>
    </defs>

    <g aria-hidden="true">
      <!-- Solder mask, routed tracks, plated vias and silkscreen. -->
      <rect x="25" y="8" width="1068" height="487" rx="15" fill="#042441"/>
      <rect x="25" y="5" width="1068" height="485" rx="15" :fill="paint('pcb')" stroke="#07345c" stroke-width="2"/>
      <rect x="28" y="8" width="1062" height="479" rx="12" fill="none" stroke="#86cbe2" stroke-opacity=".6" stroke-width="2"/>
      <path d="M38 88H149L174 113V183H38ZM38 322H162V361L124 399H38ZM338 92H441L460 111V140H387ZM826 101H973V193H826ZM816 301H960V392H816Z" fill="#168ac2" opacity=".29"/>
      <g fill="none" stroke-linejoin="round">
        <path :d="routes" stroke="#002f66" stroke-opacity=".53" stroke-width="8"/>
        <path :d="routes" stroke="#2887bd" stroke-opacity=".76" stroke-width="4.5"/>
        <path :d="routes" stroke="#73c2e0" stroke-opacity=".42" stroke-width="1.2" transform="translate(-1 -1)"/>
      </g>
      <rect x="28" y="8" width="1062" height="479" rx="12" :fill="paint('grain')"/>
      <use v-for="([x,y], i) in vias" :key="i" :href="refTo('via')" :x="x" :y="y"/>
      <g v-for="(pins,row) in headers" :key="row" :transform="`translate(62 ${row ? 459 : 36})`">
        <rect x="-25" y="-23" width="1038" height="46" rx="4" fill="#082f66" fill-opacity=".52" stroke="#d3edee" stroke-width="2.2"/>
        <g v-for="(pin,i) in pins" :key="i" :transform="`translate(${52*i} 0)`">
          <use :href="refTo('hole')"/>
          <text :y="row ? -32 : 46" fill="#f0fcff" font-size="22" font-weight="700">{{ pin }}</text>
        </g>
      </g>
      <g fill="#ecf9ff" font-weight="700" font-size="18">
        <text x="272" y="106" letter-spacing="2">BOOT</text>
        <text x="212" y="106">0</text><text x="329" y="106">1</text>
        <text x="193" y="144">0</text><text x="193" y="205">1</text>
        <text transform="translate(203 331) rotate(-90)">RESET</text>
        <text x="916" y="119" font-size="20">PC13</text><text x="917" y="389" font-size="20">PWR</text>
        <text x="762" y="115">Y1</text><text x="862" y="294" font-size="14">Y2</text>
        <text x="1040" y="134" font-size="18" letter-spacing="2">SWD</text>
        <text x="397" y="236" font-size="16">U1</text>
      </g>
      <g v-for="([x,y,angle,code],i) in passives" :key="i" :transform="`translate(${x} ${y}) rotate(${angle})`">
        <use :href="refTo('pad')"/>
        <rect x="-12" y="-9.6" width="24" height="19" rx="1.7" :fill="code ? '#25272b' : paint('ceramic')"/>
        <path d="M-11-8h22" stroke="#fff" opacity=".37"/>
        <text v-if="code" y="3" font-size="10.5" fill="#e1e0d5" font-family="monospace">{{ code }}</text>
      </g>

      <!-- Micro-B receptacle, folded shield and five contacts. -->
      <g transform="translate(5 250)">
        <rect x="14" y="-87" width="122" height="181" rx="8" fill="#001635" opacity=".65"/>
        <rect x="92" y="-69" width="44" height="138" rx="5" :fill="paint('plastic')"/>
        <g v-for="n in 5" :key="n" :transform="`translate(115 ${(n-3)*14})`">
          <rect x="0" y="-4.5" width="35" height="9" rx="2" :fill="paint('lead')"/>
          <rect x="3" y="-3" width="20" height="6" :fill="paint('gold')"/>
        </g>
        <path d="M5-82H90V-73H118V73H90V82H5Z" :fill="paint('chrome')" stroke="#586673" stroke-width="2"/>
        <path d="M11-69H103V69H11Z" :fill="paint('quartz')"/>
        <path d="M18-65H95M18 65H95M82-68V68" stroke="#89939b" fill="none" stroke-width="1.6"/>
        <g v-for="side in [-1,1]" :key="side" :transform="`scale(1 ${side})`">
          <rect x="33" y="73" width="37" height="17" rx="3" :fill="paint('tin')" stroke="#798994"/>
          <path d="M29 22H78V44H29Z" fill="#48515b"/><path d="M32 24H77L68 41H32Z" :fill="paint('chrome')"/>
          <path d="M27 22V44H71" fill="none" stroke="#fff" stroke-width="2"/>
          <rect x="92" y="26" width="14" height="29" rx="3" fill="#242e39"/>
          <path d="M7 79H80M11 68H83" stroke="#fbffff" stroke-width="2.2"/>
        </g>
        <rect x="0" y="-88" width="13" height="176" rx="3" :fill="paint('tin')" stroke="#596a74"/>
        <path d="M3-85V85M15-63V63" stroke="#fff" stroke-width="2"/>
      </g>

      <!-- BOOT0 / BOOT1, both strapped low. -->
      <g v-for="y in [142,198]" :key="y" :transform="`translate(216 ${y})`">
        <rect x="-9" y="-25" width="144" height="57" rx="6" fill="#001730" opacity=".66"/>
        <path d="M-10-17L-3-25H123L132-16V16L123 25H-3L-10 17Z" :fill="paint('plastic')" stroke="#07131f" stroke-width="2"/>
        <use :href="refTo('post')" x="108"/>
        <rect x="-12" y="-26" width="99" height="52" rx="6" :fill="paint('amber')" stroke="#9b5500" stroke-width="1.7"/>
        <rect x="-7" y="-20" width="89" height="40" rx="4" fill="#ffc220" stroke="#fff199" stroke-width="1.5"/>
        <path d="M-2-15H73V15H-2Z" fill="#af5c04"/><rect x="1" y="-11" width="69" height="23" rx="2" fill="#432508"/>
        <rect x="10" y="-6" width="53" height="13" rx="3" :fill="paint('gold')"/>
        <use :href="refTo('post')" x="10"/><use :href="refTo('post')" x="62"/>
        <path d="M26-16V16H46V-16Z" :fill="paint('amber')"/><path d="M-6-22H80" stroke="#fff5ad" stroke-width="3"/>
      </g>

      <!-- Tactile switch with stamped steel top and rivets. -->
      <g transform="translate(276 331)">
        <rect x="-54" y="-50" width="113" height="112" rx="9" fill="#00162d" opacity=".64"/>
        <rect v-for="y in [-42,24]" :key="y" x="-69" :y="y" width="138" height="19" rx="3" :fill="paint('tin')"/>
        <rect x="-56" y="-56" width="112" height="112" rx="7" fill="#161b20"/>
        <rect x="-52" y="-53" width="104" height="104" rx="9" :fill="paint('quartz')" stroke="#fafbf9" stroke-width="2"/>
        <g v-for="n in 4" :key="n" :transform="`rotate(${90*n})`">
          <circle cx="-38" cy="-38" r="8.5" fill="#495664"/><circle cx="-38" cy="-37" r="6.8" :fill="paint('button')"/>
        </g>
        <circle r="40" :fill="paint('tin')"/><circle r="36" fill="#0a0f16"/>
        <circle cy="-2" r="31" :fill="paint('button')" stroke="#606770" stroke-width="1.6"/>
        <circle cy="-2" r="28" :fill="paint('grain')"/><path d="M-25-14Q-12-37 12-28" stroke="#949ba2" stroke-width="2.5" fill="none"/>
      </g>

      <!-- 48 gull-wing leads, mould bevel, pin 1 and laser markings. -->
      <g transform="translate(552 250) rotate(45)">
        <rect x="-85" y="-85" width="183" height="183" rx="6" fill="#011225" opacity=".71"/>
        <g v-for="side in 4" :key="side" :transform="`rotate(${90*side})`">
          <use v-for="n in 12" :key="n" :x="(n-6.5)*12.5" :href="refTo('foot')"/>
        </g>
        <rect x="-89" y="-89" width="178" height="178" rx="5" fill="#0b0d11" stroke="#06090e" stroke-width="2"/>
        <path d="M-88 85V-86L-85-89H86L78-80H-79V77Z" fill="#636971"/>
        <rect x="-83" y="-83" width="166" height="166" rx="4" :fill="paint('mould')" stroke="#373c41" stroke-width="2"/>
        <rect x="-82" y="-82" width="164" height="164" :fill="paint('grain')" opacity=".73"/>
        <circle cx="67" cy="-67" r="8" fill="#121518" stroke="#50555a" stroke-width="1.5"/>
        <path d="M60-65Q67-55 74-65" stroke="#73797b" fill="none"/>
        <g fill="#c4c6c3" transform="rotate(-90)">
          <text y="-39" font-weight="700" font-style="italic" font-size="29" letter-spacing="-2">ST</text>
          <text y="-7" font-size="22" letter-spacing=".7" font-weight="600">STM32</text>
          <text y="18" font-size="21" letter-spacing=".8">F103C8T6</text>
          <text y="43" font-family="monospace" font-size="14" letter-spacing="1.5" opacity=".75">ARM®  M3</text>
        </g>
      </g>

      <!-- HC-49 can and cylindrical 32.768 kHz watch crystal. -->
      <g transform="translate(763 250)">
        <rect x="-55" y="-115" width="120" height="244" rx="59" fill="#001d35" opacity=".72"/>
        <rect x="-58" y="-120" width="116" height="240" rx="57" :fill="paint('chrome')" stroke="#465868" stroke-width="2"/>
        <rect x="-53" y="-115" width="106" height="230" rx="52" fill="#707c85" stroke="#f4f4ef" stroke-width="2"/>
        <rect x="-48" y="-110" width="96" height="220" rx="47" :fill="paint('quartz')" stroke="#8796a3" stroke-width="3"/>
        <rect x="-43" y="-105" width="86" height="210" rx="42" fill="none" stroke="#f9ffff" stroke-width="2"/>
        <path d="M-39 50V-54Q-39-99 2-99" stroke="#fff" opacity=".65" fill="none" stroke-width="4"/>
        <text transform="rotate(-90)" y="7" font-size="22" font-family="monospace" font-weight="600" fill="#616f7c" letter-spacing="2">8.000</text>
      </g>
      <g transform="translate(837 250)">
        <path d="M0-8h-10m10 16h-10" stroke="#ccc" stroke-width="4"/>
        <rect x="-3" y="-22" width="59" height="46" rx="5" fill="#002348"/>
        <rect x="0" y="-20" width="55" height="40" rx="5" :fill="paint('chrome')" stroke="#536271"/>
        <path d="M4-18V18M49-18V18" stroke="#798590" stroke-width="2"/>
      </g>

      <!-- Right-angle SWD header. -->
      <g v-for="(name,i) in swd" :key="name" :transform="`translate(1037 ${172+52*i})`">
        <text x="-48" y="6" font-size="17" font-weight="700" fill="#f4ffff">{{ name }}</text>
        <circle r="17" :fill="paint('tin')" stroke="#042e50" stroke-width="2"/>
        <path d="M-5-7H125L134-3V3L125 7H-5Z" :fill="paint('gold')" stroke="#805015" stroke-width="1"/>
        <path d="M6-3H125L131 0" stroke="#fff2ad" stroke-width="2" fill="none"/>
        <use :href="refTo('post')"/>
        <path d="M21-20L27-26H64L71-19V19L64 26H27L21 20Z" :fill="paint('plastic')" stroke="#101720" stroke-width="2"/>
        <rect x="27" y="-20" width="37" height="40" rx="3" :fill="paint('mould')"/>
        <path d="M26 17V-20H64" stroke="#67717d" fill="none" stroke-width="1.5"/>
      </g>

      <!-- Separate lenses keep the red supply indicator lit in both states. -->
      <g v-for="(y,i) in [167,330]" :key="y" :transform="`translate(917 ${y})`">
        <rect x="-22" y="-37" width="44" height="74" rx="4" fill="none" stroke="#e3f6f5" stroke-width="2"/>
        <rect x="-16" y="-32" width="32" height="64" rx="4" :fill="paint('tin')"/>
        <rect x="-18" y="-21" width="36" height="42" rx="4" fill="#dedfc9" stroke="#7c8077" stroke-width="2"/>
        <rect x="-13" y="-17" width="26" height="34" rx="4" :fill="i ? '#ff5032' : lit ? '#acff55' : '#376954'"/>
        <rect x="-7" y="-9" width="14" height="18" rx="2" :fill="i || lit ? '#ffffbd' : '#9dad6d'"/>
        <path d="M-12 9V-14H8" fill="none" stroke="#fff" opacity=".66" stroke-width="2.5"/>
        <g v-if="i || lit">
          <circle :r="i ? 54 : 82" :fill="paint(i ? 'red' : 'green')"/>
          <rect x="-11" y="-16" width="22" height="32" rx="5" :fill="i ? '#ffdbac' : '#e9ffab'"/>
          <rect x="-7" y="-12" width="14" height="24" rx="4" fill="#ffffef"/>
        </g>
      </g>
    </g>

    <g v-for="t in targets" :key="t.part" class="bp-target" role="button" tabindex="0"
      :aria-label="t.name" :transform="`translate(${t.x} ${t.y}) rotate(${'angle' in t ? t.angle : 0})`"
      @click="emit('select', t.part)" @keydown.enter.prevent="!$event.repeat && emit('select', t.part)"
      @keydown.space.prevent @keyup.space.prevent="emit('select', t.part)">
      <title>{{ t.name }}</title>
      <rect :x="-t.w/2" :y="-t.h/2" :width="t.w" :height="t.h" :rx="t.r" fill="transparent" stroke="transparent" stroke-width="4"/>
    </g>
  </svg>
</template>

<style scoped>
.blue-pill {
  display: block;
  width: 100%;
  height: auto;
  user-select: none;
}
.bp-target {
  cursor: pointer;
  outline: none;
  touch-action: manipulation;
}
.bp-target:hover rect {
  stroke: #c2edffd9;
  fill: #d4f5ff10;
}
.bp-target:focus-visible rect {
  stroke: #fff6a3;
  stroke-width: 6;
  stroke-dasharray: 12 5;
}
</style>
