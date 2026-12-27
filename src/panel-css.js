export default `
:host{display:block;color:var(--uploadwhy-ink,#1d2433);font:inherit;line-height:1.5;
--ink:var(--uploadwhy-ink,#1d2433);--soft:var(--uploadwhy-soft,#596275);--line:var(--uploadwhy-line,#d5d9e2);--bg:var(--uploadwhy-bg,#fff);
--accent:var(--uploadwhy-accent,#2f4bc7);--on-accent:var(--uploadwhy-on-accent,#fff);--bad:var(--uploadwhy-bad,#b3261e);--good:var(--uploadwhy-good,#1b6e4b);--tint:var(--uploadwhy-tint,#f3f5fa)}
:host([hidden]){display:none}
*{box-sizing:border-box}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);margin:0}
.panel{background:var(--bg)}
h3{font-size:1.3em;line-height:1.25;margin:0 0 .3em;text-wrap:balance}
h3:focus{outline:none}
h4{font-size:1em;margin:0 0 .15em}
p{margin:.35em 0}
.bad{color:var(--bad)}.good{color:var(--good)}
.meta{color:var(--soft);font-size:.9em;overflow-wrap:anywhere}
.problems{list-style:none;padding:0;margin:1em 0}
.problems>li{border-top:1px solid var(--line);padding:.8em 0}
.problems>li:last-child{border-bottom:1px solid var(--line)}
.fix{color:var(--good)}
.tag{display:inline-block;font-size:.78em;font-weight:600;border:1px solid var(--line);border-radius:4px;padding:0 .45em;margin-right:.5em;color:var(--soft)}
fieldset{border:1px solid var(--line);border-radius:8px;margin:1em 0;padding:.6em .9em}
legend{font-weight:600;padding:0 .3em}
.radio{display:flex;gap:.6em;padding:.45em 0;align-items:flex-start}
.radio input{margin-top:.35em;accent-color:var(--accent)}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13em),1fr));gap:.8em;margin:.7em 0}
.field{display:grid;gap:.25em;font-weight:600;font-size:.92em}
.field.one{margin:1em 0}
select{font:inherit;font-size:16px;font-weight:400;width:100%;min-height:44px;padding:.4em .6em;border:1px solid var(--soft);border-radius:8px;background:var(--bg);color:var(--ink)}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;font-size:.86em;min-width:100%;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.45em .7em;border-bottom:1px solid var(--line);vertical-align:top;white-space:pre;max-width:22em;overflow:hidden;text-overflow:ellipsis}
tr:last-child td{border-bottom:0}
th{background:var(--tint)}
.diff td{white-space:pre-wrap;overflow-wrap:anywhere;min-width:11em}
.diff td:first-child,.diff th:first-child{min-width:0}
.note{background:var(--tint);border-radius:8px;padding:.6em .9em;margin:.9em 0;font-size:.93em}
.note ul{margin:.3em 0;padding-left:1.2em}
.main,.second{font:inherit;font-weight:600;display:inline-block;min-height:48px;padding:.65em 1.2em;border-radius:8px;border:1.5px solid var(--accent);cursor:pointer;text-decoration:none;text-align:center;overflow-wrap:anywhere;max-width:100%}
.main{background:var(--accent);color:var(--on-accent)}
.second{background:transparent;color:var(--accent)}
.main:disabled{opacity:.65;cursor:default}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.result:not(:empty){margin-top:1.4em;border:2px dashed var(--good);border-radius:10px;padding:1.1em}
.changes{padding-left:1.2em;margin:.5em 0}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:.9em;margin:1em 0;align-items:end}
figure{margin:0;min-width:0}
img{display:block;max-width:100%;max-height:260px;border:1px solid var(--line);background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px}
figcaption{font-size:.88em;margin-top:.4em}
.noimg{display:block;padding:1.5em .5em;border:1px solid var(--line);font-size:.88em;color:var(--soft)}
.actions{display:flex;flex-wrap:wrap;gap:.7em;margin:1em 0 .5em}
.fail{color:var(--bad);font-weight:600}
@media (max-width:480px){.main,.second{width:100%}}
`;
