import { miniClient } from "./miniClient";

// Public shell only. Patient data is requested after authenticated launch.
export const page = (nonce: string) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Ronda MD · Mi jornada</title>
<script src="https://telegram.org/js/telegram-web-app.js?65"></script>
<style>
:root{--ink:#153747;--teal:#087565;--tint:#e4f4ef;--line:#dbe6ea;--sub:#526b77;--soft:#f1f6f7;--pale:#c2f5e3}
*{box-sizing:border-box}body{background:#f3f7f8;color:var(--ink);margin:0;font:16px/1.45 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
header,.bar,.line,.tabs,.flex,.between,.row{display:flex;align-items:center;gap:10px}header,.between{justify-content:space-between}
header{background:white;padding:10px max(16px,calc((100vw - 900px)/2));border-bottom:1px solid var(--line)}
strong.logo{font-size:21px;letter-spacing:-.9px;white-space:nowrap}em{font-style:normal;color:var(--teal)}
svg{vertical-align:middle}main,.bar,#notice{max-width:932px;margin:auto;padding:0 16px}
main{padding-bottom:calc(65px + env(safe-area-inset-bottom))}.bar{margin-top:18px;gap:5px}
button,input,textarea,select{font:inherit;color:inherit}button{font-size:14px;font-weight:650;cursor:pointer;border:none;border-radius:10px;padding:10px 13px;min-height:42px;background:var(--soft);text-align:center}
button:hover{filter:brightness(.96)}button:disabled{opacity:.6;cursor:wait}button:focus-visible,summary:focus-visible{outline:3px solid #50aa99}
.bar button{flex:1}.bar .on,.primary{background:var(--teal);color:white}.bar button:not(.on){background:white;border:1px solid var(--line)}
.flex{flex-wrap:wrap}.wide{width:100%;margin-top:10px}.quiet{background:transparent;color:var(--teal);padding:6px}.pill,.clock,.bed{background:var(--tint);color:#075f55;font-weight:650;display:inline-block;border-radius:8px;font-size:14px;padding:5px 9px}
.clock,.bed{min-width:56px;text-align:center;font-variant-numeric:tabular-nums}.bed{font-size:18px;padding:10px}
small,#notice,.muted{color:var(--sub);font-size:14px;display:block}#notice{margin-top:10px;font-size:13px}
h1,h2,h3,p{margin:0}h1{font-size:clamp(24px,4vw,30px);letter-spacing:-.9px}h2{font-size:18px;letter-spacing:-.4px}p{margin:8px 0}
.hero{background:#143e4e;color:white;border-radius:19px;padding:20px;margin:14px 0}
.hero small,.hero .eyebrow{color:#c0dfe0}.hero button{background:var(--pale);color:#0b453c}.hero p{font-size:15px}
.eyebrow{font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--sub);margin:18px 0 8px}.hero .eyebrow{margin:0 0 6px}
section{padding:16px;background:white;border:1px solid var(--line);border-radius:15px;margin:12px 0}
.cardrow{padding:14px 0;background:white;border-radius:0;text-align:left;width:100%;font-size:16px;font-weight:500}
.cardrow+.cardrow,.fact+.fact{border-top:1px solid var(--line)}
.cardrow:first-child{padding-top:3px}.cardrow:last-child{padding-bottom:3px}.grow{flex:1;min-width:0}
.cardrow small{font-size:13px;margin-top:4px}.chev{font-size:22px;color:var(--teal)}
.tabs{gap:15px;overflow-x:auto;margin-top:8px;border-bottom:1px solid var(--line)}.tabs button{border-radius:0;background:none;color:var(--sub);padding:8px 0;white-space:nowrap;border-bottom:3px solid transparent}
.tabs button.on{color:var(--teal);border-color:var(--teal)}.warn,.late{color:#8b430e;background:#fff1df;padding:8px;border-radius:9px;font-size:14px}.late{padding:5px}
.fact{padding:12px 0}.fact p,.pre{white-space:pre-wrap}.fact:last-child{padding-bottom:0}
label{display:block;font-weight:600;font-size:15px;margin:14px 0}textarea,input,select{width:100%;display:block;background:white;border:1px solid #b9ccd1;border-radius:10px;padding:11px;font-size:16px;font-weight:400;margin-top:5px;min-width:0}
textarea{resize:vertical;min-height:95px}.choice{display:flex;align-items:flex-start;gap:10px;font-weight:400;cursor:pointer}
input[type=checkbox]{width:20px;height:20px;flex:none;margin-top:2px;accent-color:var(--teal)}
dialog{color:inherit;max-height:90dvh;border:0;border-radius:20px;width:min(96vw,570px);padding:18px;overscroll-behavior:contain}
dialog::backdrop{background:#102d40a0}dialog .bar{padding:0}dialog .between{margin-bottom:10px}dialog h2{font-size:19px}
dialog .foot{position:sticky;bottom:-18px;padding:10px 0;background:white;border-top:1px solid var(--line)}
details{padding:10px 0}summary{font-size:15px;color:var(--teal);cursor:pointer;font-weight:600}
#notice.error{font-size:15px;color:#983913}button.close{min-width:42px;font-size:19px}#out{min-height:250px}
@media(min-width:720px){.grid{display:grid;grid-template-columns:1.16fr 1fr;gap:16px}.bar{max-width:440px;margin-left:max(0px,calc((100vw - 932px)/2))}.hero{padding:23px}.tabs{gap:24px}}
@media(max-width:420px){.tabs{gap:12px}.tabs button{font-size:13px}.hero{padding:16px}button{padding:9px 10px}.logo+button{font-size:13px}}
</style></head>
<body><header><div class="flex"><svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#087565"/><path d="M6 18h7l3-9 5 18 3-9h6" stroke="white" stroke-width="2.5" stroke-linejoin="round" fill="none"/></svg>
<strong class="logo">Ronda <em>MD</em></strong></div><button id="reload">Actualizar</button></header>
<nav class="bar" aria-label="Vistas principales"></nav>
<p id="notice" role="status">Abriendo desde Telegram…</p><main></main><dialog></dialog>
<script nonce="${nonce}">${miniClient}</script></body></html>`;
