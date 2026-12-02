// core/dialog.js — el cartel de confirmación de todos los juegos (en lugar del confirm() del navegador).
// Es el mismo en Comarca, La Isla y Nébula; cada página le da sus colores y su letra con variables CSS:
//   --dlg-bg (fondo de la tarjeta), --dlg-ink (texto), --dlg-mute (texto secundario), --dlg-line (borde),
//   --dlg-accent (botón principal y título), --dlg-accent-ink (texto del botón principal), --dlg-danger, --dlg-font (títulos)
// Teclas: Enter confirma, Esc cancela. Tocar afuera también cancela.

const CSS = `
.cdlg{position:fixed;inset:0;z-index:200;display:grid;place-items:center;padding:16px;background:rgba(2,4,10,.55);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);animation:cdlgIn .16s ease-out}
.cdlg .cdlg-card{width:min(420px,100%);padding:22px 22px 18px;border-radius:16px;background:var(--dlg-bg,#161b26);color:var(--dlg-ink,#eef2f8);border:1px solid var(--dlg-line,rgba(255,255,255,.14));box-shadow:0 24px 60px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.03) inset;animation:cdlgPop .2s cubic-bezier(.2,1.3,.4,1)}
.cdlg .ic{font-size:26px;line-height:1;margin-bottom:8px}
.cdlg h2{margin:0 0 6px;font:700 19px/1.25 var(--dlg-font,inherit);letter-spacing:.02em;color:var(--dlg-accent,#7af0ff)}
.cdlg p{margin:0 0 18px;color:var(--dlg-mute,#a9b4c4);font-size:14px;line-height:1.45}
.cdlg .bt{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
.cdlg button{font-family:inherit;font-weight:600;font-size:14px;line-height:1;padding:11px 16px;border-radius:11px;cursor:pointer;border:1px solid var(--dlg-line,rgba(255,255,255,.18));background:transparent;color:var(--dlg-ink,#eef2f8);transition:transform .08s,background .15s,border-color .15s}
.cdlg button:hover{background:rgba(255,255,255,.06)}
.cdlg button:active{transform:translateY(1px)}
.cdlg button.yes{background:var(--dlg-accent,#7af0ff);border-color:var(--dlg-accent,#7af0ff);color:var(--dlg-accent-ink,#06121c)}
.cdlg button.yes:hover{filter:brightness(1.08);background:var(--dlg-accent,#7af0ff)}
.cdlg.danger button.yes{background:var(--dlg-danger,#e2574c);border-color:var(--dlg-danger,#e2574c);color:#fff}
.cdlg.danger h2{color:var(--dlg-danger,#ff8a7a)}
.cdlg button:focus-visible{outline:2px solid var(--dlg-accent,#7af0ff);outline-offset:2px}
@keyframes cdlgIn{from{opacity:0}}
@keyframes cdlgPop{from{opacity:0;transform:translateY(8px) scale(.97)}}
@media (prefers-reduced-motion:reduce){.cdlg,.cdlg .cdlg-card{animation:none}}`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let styled = false;

/**
 * Pregunta y espera la respuesta. Devuelve una promesa con true (sí) o false (no).
 * @param o.title   la pregunta
 * @param o.text    una línea que explica qué pasa (opcional)
 * @param o.yes     texto del botón que confirma
 * @param o.no      texto del botón que cancela
 * @param o.icon    un emoji arriba (opcional)
 * @param o.danger  si la acción borra o abandona algo: el botón principal va en rojo
 */
export function askConfirm({ title, text = '', yes = 'Sí', no = 'Cancelar', icon = '', danger = false } = {}) {
  if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
  return new Promise(resolve => {
    const el = document.createElement('div');
    el.className = 'cdlg' + (danger ? ' danger' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="cdlg-card">${icon ? `<div class="ic">${icon}</div>` : ''}<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<div class="bt"><button class="no">${esc(no)}</button><button class="yes">${esc(yes)}</button></div></div>`;
    const done = v => { removeEventListener('keydown', key, true); el.remove(); resolve(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); } };
    el.addEventListener('pointerdown', e => { if (e.target === el) done(false); });
    el.querySelector('.no').onclick = () => done(false);
    el.querySelector('.yes').onclick = () => done(true);
    addEventListener('keydown', key, true);
    document.body.appendChild(el);
    el.querySelector('.yes').focus();
  });
}
