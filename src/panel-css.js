// The repair bench look. Every colour can be set from the host page with --uploadwhy-* variables.
// Without them the panel follows the color-scheme of the host page, and is light if the page has none.
const colours = (pick) => Object.entries({
  ink: ['#12221e', '#e7efec'], soft: ['#4c5d57', '#a5b6b0'], line: ['#c2ccc8', '#374842'], bg: ['#fbfcfb', '#16201d'], tint: ['#edf1ef', '#202c28'],
  accent: ['#0d5a4a', '#6fd3b6'], 'on-accent': ['#fff', '#06231c'], bad: ['#a92a1c', '#ff9f91'], good: ['#1c6a3a', '#8bdca4'],
  mat: ['#14584a', '#0d3a31'], 'mat-line': ['#2c6f60', '#1d5548'], 'on-mat': ['#f2faf6', '#f2faf6'], tag: ['#f6c945', '#e4b63a'], 'on-tag': ['#1d1905', '#1d1905'],
}).map(([name, pair]) => `--${name}:var(--uploadwhy-${name},${pick(...pair)})`).join(';');

export default `
:host{display:block;color:var(--ink);font:inherit;line-height:1.5;${colours((light) => light)}}
@supports (color:light-dark(#fff,#000)){:host{${colours((light, dark) => `light-dark(${light},${dark})`)}}}
:host([hidden]){display:none}
*{box-sizing:border-box}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);margin:0}
.panel{background:var(--bg);container-type:inline-size}
h3{font:800 1.65em/1.1 "Avenir Next Condensed","Roboto Condensed","Arial Narrow","Helvetica Neue",sans-serif;margin:0 0 .25em;text-wrap:balance}
h3:focus{outline:none}
h4{font-size:1em;margin:0 0 .15em}
p{margin:.35em 0}
.bad{color:var(--bad)}.good{color:var(--good)}
.meta{color:var(--soft);font-size:.94em;overflow-wrap:anywhere}
.busy{margin:0;padding:1.4em 1em;color:var(--on-mat);background:var(--mat);font-weight:600;overflow-wrap:anywhere}

.mat{color:var(--on-mat);margin:1em 0;padding:1em;background:linear-gradient(var(--mat-line) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,var(--mat-line) 1px,transparent 1px) 0 0/24px 24px,var(--mat)}
.gauge{background:var(--mat);padding:.5em .7em;margin-bottom:1em}
.rule{position:relative;height:1.9em;border-bottom:2px solid var(--on-mat);background:repeating-linear-gradient(90deg,var(--on-mat) 0 1px,transparent 1px 10%) 0 100%/100% .45em no-repeat;margin:0 .5em}
.room{position:absolute;bottom:0;height:.9em;min-width:3px;background:color-mix(in srgb,var(--on-mat) 45%,transparent)}
.mark{position:absolute;bottom:-1px;width:3px;height:1.75em;margin-left:-1.5px;background:var(--tag)}
.mark::before{content:"";position:absolute;top:0;left:-4px;border:5.5px solid transparent;border-top:9px solid var(--tag)}
.mark.copy{background:#a9f0c1}.mark.copy::before{border-top-color:#a9f0c1}
.sizes{display:flex;flex-wrap:wrap;gap:.1em 1.4em;margin:.5em 0 0;font-size:.94em;font-variant-numeric:tabular-nums}
.sizes b{font-weight:700}
.places{display:grid;gap:1em}
figure{margin:0;min-width:0;display:flex;flex-direction:column;align-items:flex-start}
img,.sheet{box-shadow:0 2px 5px #0005}
img{display:block;max-width:100%;max-height:250px;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px}
.photo{position:relative;display:block;max-width:100%}.frame{position:absolute;outline:3px solid var(--tag);outline-offset:-3px;box-shadow:0 0 0 99em #000a}
.photo{overflow:hidden}
.slide{display:grid;gap:.3em;font-weight:600;font-size:.94em;padding:.5em 0}.slide[hidden]{display:none}
input[type=range]{width:100%;height:44px;margin:0;accent-color:var(--accent);cursor:pointer}
.sheet{display:grid;place-content:end start;width:7.6em;height:9.6em;padding:.6em;color:#12221e;background:linear-gradient(225deg,transparent 1.35em,#fbfcfb 0);font:800 1.25em/1 "Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif;box-shadow:none;position:relative}
.sheet::before{content:"";position:absolute;top:0;right:0;border:.95em solid #c2ccc8;border-top-color:transparent;border-right-color:transparent}
.sheet::after{content:"";position:absolute;inset:2.3em .7em 2.2em;background:repeating-linear-gradient(#9aaaa4 0 2px,transparent 2px .62em)}
.sheet.rows::after{background:repeating-linear-gradient(#9aaaa4 0 1px,transparent 1px .8em),repeating-linear-gradient(90deg,#9aaaa4 0 1px,transparent 1px 1.7em);border:1px solid #9aaaa4}
figcaption{background:var(--mat);font-size:.94em;margin-top:.5em;padding:.1em .4em;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.tags{list-style:none;margin:0 0 0 1.1em;padding:.7em 0 0;border-left:2px solid var(--on-mat);max-width:calc(100% - 1.1em)}
.tags li{position:relative;padding:0 0 .55em 1.1em}
.tags li::before{content:"";position:absolute;left:0;top:1.15em;width:1.2em;border-top:2px solid var(--on-mat)}
.tags li:last-child::after{content:"";position:absolute;left:-2px;top:calc(1.15em + 2px);bottom:0;width:2px;background:var(--mat)}
.tab{position:relative;display:inline-flex;gap:.55em;min-height:2.4em;align-items:center;padding:.3em .8em .3em 1.5em;font-size:.94em;font-weight:600;line-height:1.25;color:var(--on-tag);background:var(--tag);clip-path:polygon(.7em 0,100% 0,100% 100%,.7em 100%,0 70%,0 30%)}
.tab::before{content:"";position:absolute;left:.5em;top:50%;width:.5em;height:.5em;margin-top:-.25em;border-radius:50%;background:var(--mat)}
.tab b{font-variant-numeric:tabular-nums}
.tab.hand{color:#fff;background:#a92a1c}
.tab.know{color:#12221e;background:#dce6e2}
.tab.done{color:#0b3319;background:#a9f0c1}
.cleared{display:flex;flex-wrap:wrap;gap:.45em;list-style:none;margin:.7em 0 0;padding:0}
.space{display:grid;place-content:center;min-height:9em;width:100%;padding:1em;text-align:center;border:2px dashed var(--on-mat)}
.space span{background:var(--mat);padding:.2em .5em}
@container (min-width:560px){.places.two{grid-template-columns:1.15fr 1fr;gap:1.4em}.space{min-height:12em}}

.problems{list-style:none;padding:0;margin:1.2em 0}
.problems>li{display:grid;grid-template-columns:2.6em 1fr;border-top:1px solid var(--line);padding:.9em 0}
.problems>li:last-child{border-bottom:1px solid var(--line)}
.num{font:800 1.65em/1 "Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif;color:var(--soft);font-variant-numeric:tabular-nums}
.fix{color:var(--good)}
.tag{display:inline-block;font-size:.85em;font-weight:600;border:1px solid var(--soft);padding:0 .45em;margin-right:.5em;color:var(--soft)}
fieldset{border:1px solid var(--soft);border-radius:3px;margin:1em 0;padding:.6em .9em;min-width:0}
legend{font-weight:600;padding:0 .3em}
.radio{display:flex;gap:.6em;padding:.55em 0;align-items:flex-start}
.radio input{width:1.1em;height:1.1em;margin:.2em 0 0;flex:none;accent-color:var(--accent)}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13em),1fr));gap:.8em;margin:.7em 0}
.field{display:grid;gap:.25em;font-weight:600;font-size:.94em}
.field.one{margin:1em 0}
select{font:inherit;font-size:16px;font-weight:400;width:100%;min-height:44px;padding:.4em .6em;border:1.5px solid var(--soft);border-radius:3px;background:var(--bg);color:var(--ink)}
.scroll{overflow-x:auto;border:1px solid var(--line)}
table{border-collapse:collapse;font-size:.88em;min-width:100%;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.45em .7em;border-bottom:1px solid var(--line);vertical-align:top;white-space:pre;max-width:22em;overflow:hidden;text-overflow:ellipsis}
tr:last-child td{border-bottom:0}
th{background:var(--tint)}
.diff td{white-space:pre-wrap;overflow-wrap:anywhere;min-width:11em}
.diff td:first-child,.diff th:first-child{min-width:0}
.note{background:var(--tint);border-left:4px solid var(--tag);padding:.6em .9em;margin:.9em 0;font-size:.94em}
.note ul{margin:.3em 0;padding-left:1.2em}
.main,.second{font:inherit;font-weight:600;display:inline-block;min-height:48px;padding:.65em 1.3em;border-radius:3px;border:2px solid var(--accent);cursor:pointer;text-decoration:none;text-align:center;overflow-wrap:anywhere;max-width:100%}
.main{background:var(--accent);color:var(--on-accent)}
.second{background:transparent;color:var(--accent)}
.main:disabled{background:transparent;color:var(--accent);border-style:dashed;cursor:default}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.result:not(:empty){margin:1.2em 0 1.6em;border-top:4px solid var(--good);padding-top:.9em}
.result.part:not(:empty){border-top-color:var(--bad)}
.changes{padding-left:1.2em;margin:.5em 0}
.actions{display:flex;flex-wrap:wrap;gap:.7em;margin:1em 0 .5em}
.fail{margin:0;border-left:4px solid var(--bad);padding:.8em 1em;background:var(--tint);color:var(--bad);font-weight:600}
@container (max-width:460px){.main,.second{width:100%}.mat{padding:.7em}}
@media (prefers-reduced-motion:no-preference){.mark{transition:left .3s ease-out}.arrive{animation:set-down .28s ease-out}@keyframes set-down{from{opacity:0;transform:translateY(-10px)}}}
@media (forced-colors:active){.tab{border:1px solid}.mark,.room{background:CanvasText}}
`;
