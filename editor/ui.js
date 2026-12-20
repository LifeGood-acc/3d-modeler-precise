// Small DOM building blocks: element helper, popup menu, modal dialog, toast. No framework, no innerHTML with data.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'text') el.textContent = v
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else if (k === 'dataset') Object.assign(el.dataset, v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const kid of kids.flat(Infinity)) if (kid !== undefined && kid !== null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)))
  return el
}

/** Replace the children of `el` (null, undefined and false are skipped, nested lists are flattened). */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false))
}

let openedMenu = null
export function closeMenu() {
  if (!openedMenu) return
  const { el, anchor, onDocClick, onKey } = openedMenu
  openedMenu = null
  document.removeEventListener('pointerdown', onDocClick, true)
  document.removeEventListener('keydown', onKey, true)
  el.remove()
  anchor.setAttribute('aria-expanded', 'false')
}
export const menuOpen = () => openedMenu !== null

/**
 * items: [{ label, hint?, checked?, check?, disabled?, unavailable?, onUnavailable?, onSelect }], { sep: true } or { note: 'a sentence' }. `unavailable` (a sentence) marks an entry the edition does not have:
 * it stays visible and can be reached with the keys (aria-disabled, not disabled), its name includes the sentence, and choosing it calls onUnavailable instead of onSelect. `check` is a tick box (the menu stays open). Arrow keys move, Enter/Space choose, Escape closes and gives the
 * focus back to the button. Opens under `anchor` (inside the window).
 */
export function openMenu(anchor, items) {
  const again = openedMenu && openedMenu.anchor === anchor
  closeMenu()
  if (again) return
  const el = h('div', { class: 'menu', role: 'menu' })
  const entries = [] // { it, b }: `disabled` may be a function, asked again after every tick (the "Default" row goes off when nothing differs)
  const off = (it) => (typeof it.disabled === 'function' ? !!it.disabled() : !!it.disabled)
  const sync = () => {
    for (const { it, b } of entries) b.disabled = off(it)
  }
  const buttons = () => entries.filter((e) => !e.b.disabled).map((e) => e.b)
  for (const it of items) {
    if (it.sep) {
      el.append(h('hr', { role: 'separator' }))
      continue
    }
    if (it.note) {
      el.append(h('p', { class: 'menu-note', text: it.note }))
      continue
    }
    const isCheck = it.check !== undefined // a tick box: stays open, onSelect(on) hears the new state
    const role = isCheck ? 'menuitemcheckbox' : it.checked === undefined ? 'menuitem' : 'menuitemradio'
    const b = h('button', { type: 'button', role, class: it.unavailable ? 'unavailable' : undefined, 'aria-disabled': it.unavailable ? 'true' : undefined, 'aria-label': it.unavailable ? `${it.label}: ${it.unavailable}` : undefined, 'aria-checked': isCheck ? String(!!it.check) : it.checked === undefined ? undefined : String(!!it.checked), disabled: off(it), tabindex: '-1' }, h('span', { text: it.label }), it.hint ? h('small', { text: it.hint }) : null)
    b.addEventListener('click', () => {
      if (it.unavailable) {
        closeMenu()
        anchor.focus()
        it.onUnavailable && it.onUnavailable()
        return
      }
      if (isCheck) {
        const on = b.getAttribute('aria-checked') !== 'true'
        b.setAttribute('aria-checked', String(on))
        it.onSelect && it.onSelect(on)
        sync()
        return
      }
      closeMenu()
      anchor.focus()
      it.onSelect && it.onSelect()
    })
    el.append(b)
    entries.push({ it, b })
  }
  document.body.append(el)
  const r = anchor.getBoundingClientRect()
  el.style.top = `${Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 4)}px`
  el.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - el.offsetWidth - 4))}px`
  anchor.setAttribute('aria-expanded', 'true')
  const onDocClick = (e) => {
    if (!el.contains(e.target) && !anchor.contains(e.target)) closeMenu()
  }
  const onKey = (e) => {
    const buttons_ = buttons()
    const i = buttons_.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeMenu()
      anchor.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      buttons_[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons_.length) % buttons_.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      buttons_[e.key === 'Home' ? 0 : buttons_.length - 1]?.focus()
    } else if (e.key === 'Tab') closeMenu()
  }
  document.addEventListener('pointerdown', onDocClick, true)
  document.addEventListener('keydown', onKey, true)
  openedMenu = { el, anchor, onDocClick, onKey }
  buttons()[0]?.focus()
}

let dialogOpen = null
export const dialogIsOpen = () => dialogOpen !== null
/**
 * A modal dialog: the page behind is `inert`, Escape and a click on the dark edge close it, Tab stays inside. `build(body, close)` fills the
 * body; returns { close }. Focus goes back to the element that had it.
 */
export function openDialog({ title, build, onClose = () => {}, fallbackFocus = () => null }) {
  if (dialogOpen) dialogOpen.close()
  const previous = document.activeElement
  const behind = [...document.body.children].filter((n) => n.nodeType === 1 && !n.inert)
  behind.forEach((n) => (n.inert = true))
  const body = h('div', { class: 'dialog-body', style: 'display:flex;flex-direction:column;gap:10px' })
  const heading = h('h3', { id: 'dlg-title', text: title })
  const box = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' }, heading, body)
  const scrim = h('div', { class: 'scrim' }, box)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    scrim.removeEventListener('keydown', onKey, true)
    scrim.remove()
    behind.forEach((n) => (n.inert = false))
    dialogOpen = null
    if (previous && previous.focus && document.contains(previous) && !previous.disabled) previous.focus({ preventScroll: true })
    else fallbackFocus()?.focus({ preventScroll: true })
    onClose()
  }
  const focusables = () => [...box.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
    .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0)
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') {
      const f = focusables()
      if (!f.length) return
      const i = f.indexOf(document.activeElement)
      if (e.shiftKey && i <= 0) {
        e.preventDefault()
        f[f.length - 1].focus()
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault()
        f[0].focus()
      }
    }
  }
  scrim.addEventListener('keydown', onKey, true)
  scrim.addEventListener('click', (e) => e.target === scrim && close())
  build(body, close)
  document.body.append(scrim)
  ;(focusables()[0] || box).focus()
  dialogOpen = { close }
  return { close }
}

let toastTimer = 0
export function toast(el, text, ms = 2800) {
  el.textContent = text
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), ms)
}
