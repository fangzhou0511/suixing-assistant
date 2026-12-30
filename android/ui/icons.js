'use strict';
const paths = {
  eye:'M1.5 12Q6 4.5 12 4.5T22.5 12Q18 19.5 12 19.5T1.5 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  conceal:'M3 3l18 18M2 12q2-4 5-5.5m3-1.6 2-.4q6 0 10 7.5l-3 4m-3 2.5q-7 3-14-6.5M9 10a3.5 3.5 0 0 0 5 5',
  cell:'M4 17v3M9 13v7m5-12v12m5-16v16',
  expand:'M4 10V5h5m6 0h5v5m0 4v5h-5m-6 0H4v-5',
  clear:'M5 12h14',
  return:'m9 5-7 7 7 7m-6-7h12a6 6 0 0 1 6 6v1',
  wifi:'M2 8a15 15 0 0 1 20 0M5.5 11.5a10 10 0 0 1 13 0M9 15a5 5 0 0 1 6 0M12 19h.01',
  list:'M9.5 5.5h11m-11 6.5h11m-11 6.5h11M3 5l1.5 1.5L7 3.5M3 11.5 4.5 13 7 10M3 18l1.5 1.5 2.5-3',
  screen:'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm8 14v3m-5 0h10',
  mic:'M8 6a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0ZM4.5 11.5a7.5 7.5 0 0 0 15 0M12 19v3',
  send:'M12 20V4M5 11l7-7 7 7', arrow:'M4 12h16m-6-6 6 6-6 6', back:'m15 4-8 8 8 8',
  wave:'M3 10v4m4.5-8v12M12 3v18m4.5-15v12m4.5-8v4',
  home:'M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2Z',
  tasks:'M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 2h6a1 1 0 0 1 1 1v3H8V3a1 1 0 0 1 1-1ZM8 11h8m-8 5h5',
  grid:'M4 3h5a1 1 0 0 1 1 1v6H3V4a1 1 0 0 1 1-1Zm11 0h5a1 1 0 0 1 1 1v6h-7V4a1 1 0 0 1 1-1ZM3 14h7v7H4a1 1 0 0 1-1-1Zm11 0h7v6a1 1 0 0 1-1 1h-6Z',
  pc:'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm8 14v3m-5 0h10',
  down:'m6 9 6 6 6-6', right:'m9 6 6 6-6 6', x:'M6 6l12 12M18 6 6 18', plus:'M12 5v14M5 12h14',
  pin:'m20 10-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8',
  file:'M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 13h8m-8 4h5',
  folder:'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  mail:'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 7l9 7 9-7',
  cal:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm-2 5h18M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  bell:'M18 9a6 6 0 1 0-12 0c0 6-3 6-3 9h18c0-3-3-3-3-9ZM10 21q2 2 4 0',
  lock:'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  scan:'M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4M3 12h18',
  refresh:'M20.5 9A9 9 0 1 0 21 14m0-11v6h-6',
  check:'m4 12 5 5L20 6', shield:'m12 2 8 3v6q0 7-8 11-8-4-8-11V5ZM8 12l3 3 5-6',
  copy:'M8 9a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1ZM15 5V3H3v12h2',
  save:'M12 3v12l-5-5m5 5 5-5M4 15v5h16v-5',
  stop:'M7 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z',
  edit:'m15 4 5 5L9 20l-6 1 1-6ZM14 21h7',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  note:'M12 3 3 8v12l9-5 9 5V8ZM3 8l9 5 9-5m-9 5v2',
  more:'M5 12h.25M12 12h.25M19 12h.25',
  power:'M9 5H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16V5H9Zm13 5v4M13 7l-4 6h4l-2 4',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  out:'M10 3H4v18h6m4-4 5-5-5-5m5 5H8',
  alert:'M12 3 2 20h20ZM12 9v4m0 3v.2',
  spark:'M10 4q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8ZM19 2v6m-3-3h6'
};
function ic(name,n=21){
  return `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]||paths.spark}"/></svg>`;
}
function brand(n=34){
  return `<span class="logo"><svg width="${n}" height="${n}" viewBox="0 0 36 36" aria-hidden="true"><path d="M6 18h4l3-7 4 15 4-18 3 14 2-4h3" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="29" cy="18" r="2" fill="#8fffea"/></svg></span>`
}
function devices(){
  return `<svg class="devices" aria-hidden="true" viewBox="0 0 350 192" fill="none">
    <defs>
      <linearGradient id="silver" x1="0" y1=".2" x2=".2" y2="1"><stop stop-color="#fefeff"/><stop offset=".32" stop-color="#99accc"/><stop offset=".48" stop-color="#e9f2ff"/><stop offset=".91" stop-color="#bacbe2"/><stop offset="1" stop-color="#fff"/></linearGradient>
      <linearGradient id="screen" x1=".1" x2=".85" y1="0" y2="1"><stop stop-color="#113ebf"/><stop offset=".41" stop-color="#3978f2"/><stop offset=".78" stop-color="#5be4ff"/><stop offset="1" stop-color="#dddafa"/></linearGradient>
      <linearGradient id="pearl" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#fff"/><stop offset=".5" stop-color="#e6faff"/><stop offset="1" stop-color="#72aafa"/></linearGradient>
      <linearGradient id="light" x1="0" x2=".7" y1="0" y2=".84"><stop stop-color="#fff"/><stop offset="1" stop-color="#c9d7ff"/></linearGradient>
      <linearGradient id="ice" x1=".2" y1="0" x2=".75" y2="1"><stop stop-color="#75f8ff"/><stop offset=".38" stop-color="#078dff"/><stop offset="1" stop-color="#3d53e6"/></linearGradient>
      <radialGradient id="mist"><stop stop-color="#5185e2" stop-opacity=".58"/><stop offset="1" stop-color="#6698e9" stop-opacity="0"/></radialGradient>
      <clipPath id="wall"><rect x="100" y="23" width="181" height="109" rx="6"/></clipPath>
      <clipPath id="display"><rect x="57" y="54" width="65" height="124" rx="11"/></clipPath>
    </defs>
    <ellipse cx="173" cy="163" rx="115" ry="15" fill="url(#mist)"/>
    <ellipse cx="89" cy="178" rx="49" ry="10" fill="url(#mist)"/>
    <path d="M171 126h38l6 33 11 3q5 2 1 4h-74q-4-2 1-4l11-3Z" fill="url(#silver)" stroke="#9eb2ce" stroke-width=".7"/>
    <path d="M151 165h78" stroke="#809cc2" stroke-width="1.5" stroke-linecap="round"/>
    <rect x="92" y="15" width="197" height="125" rx="12" fill="#8593aa" stroke="#b3c6df" stroke-width="2"/>
    <rect x="93" y="15" width="194" height="123" rx="11" fill="#162342" stroke="#fff" stroke-width="1.5"/>
    <g clip-path="url(#wall)">
      <rect x="99" y="22" width="183" height="111" fill="url(#screen)"/>
      <path d="M98 15C146 161 155 45 250 109S275 160 275 160H97Z" fill="#7b66ef" opacity=".74"/>
      <path d="M95 39C146 181 198 18 264 10H95Z" fill="#8fdcff" opacity=".4"/>
      <path d="M93 130C177 154 188 59 286 60L283 153H93Z" fill="url(#ice)" stroke="#9adffa"/>
      <path d="M98 132C197 143 227 54 297 63" stroke="#64d5ff" stroke-width=".8"/>
      <path d="M110 140C193 145 244 61 295 69" stroke="#93cfff" stroke-width=".8"/>
      <path d="M122 145C209 139 241 68 296 75" stroke="#bfeaff" stroke-width=".8"/>
      <path d="M166 142C211 132 270 86 304 88V132Z" fill="url(#light)" opacity=".28"/>
      <path d="M94 13h160L99 62Z" fill="#fff" opacity=".13"/>
      <g stroke="#fff" stroke-width="5.5" stroke-linecap="round"><path d="M161 76v6m10-15v23m10-32v42m10-32v20m10-34v49m10-39v29m10-18v6"/></g>
    </g>
    <circle cx="192" cy="19" r="1.4" fill="#586882"/>
    <g transform="rotate(-8 90 118)">
      <rect x="54" y="51" width="70" height="130" rx="14" fill="#151c36" stroke="url(#silver)" stroke-width="3"/>
      <g clip-path="url(#display)">
        <rect x="57" y="54" width="65" height="124" fill="url(#pearl)"/>
        <path d="M52 117Q71 114 96 69Q113 38 131 41V181H51Z" fill="url(#screen)"/>
        <path d="M55 171C106 183 85 87 123 80V182H55Z" fill="url(#ice)"/>
        <path d="M79 185C116 151 90 137 132 106V183Z" fill="#b5dfff" opacity=".8"/>
        <path d="M65 76Q65 71 70 71H108Q114 71 114 76V98Q114 103 108 103H70Q65 103 65 98Z" fill="white" opacity=".86"/>
        <path d="M72 81h31m-31 6h22m-22 6h26" stroke="#5d95ed" stroke-width="3.4" stroke-linecap="round"/>
        <rect x="78" y="57" width="22" height="5" rx="2.5" fill="#131c32"/>
        <circle cx="89" cy="142" r="14" fill="#fff" opacity=".96"/>
        <path d="M89 149v-14m-6 6 6-6 6 6" stroke="#1875f4" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M79 173h21" stroke="white" stroke-width="2.2" stroke-linecap="round"/>
      </g>
    </g>
    <ellipse cx="265" cy="155" rx="41" ry="14" fill="url(#mist)"/>
    <circle cx="267" cy="128" r="26" stroke="#fff" stroke-width="1.6" fill="url(#light)"/>
    <circle cx="267" cy="128" r="21" fill="url(#ice)"/>
    <path d="M257 128l7 7 13-14" stroke="white" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`
}
