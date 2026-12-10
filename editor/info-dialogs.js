// The two information dialogs of the More menu: keyboard shortcuts, and About (licenses and sources).
import { h, openDialog } from './ui.js'
import { edition } from './src/edition.js'

/** `single`: { get(), set(on) } the switch for single-character keys (WCAG 2.1.4), kept by the page. */
export function openKeysDialog(T, single) {
  openDialog({
    title: T('keys_title'),
    build(body, close) {
      const box = h('input', { type: 'checkbox', id: 'keys-single', 'aria-describedby': 'keys-single-note' })
      box.checked = single.get()
      const off = h('p', { class: 'lead', id: 'keys-off-now', role: 'status', text: single.get() ? '' : T('keys_off_now') })
      box.addEventListener('change', () => {
        single.set(box.checked)
        off.textContent = box.checked ? '' : T('keys_off_now')
      })
      body.append(
        h('p', { class: 'lead', text: T('keys_lead') }),
        h('label', { class: 'check-row' }, box, h('span', { text: T('keys_single') })),
        h('p', { class: 'lead', id: 'keys-single-note', text: T('keys_single_note') }),
        off,
        h('dl', { class: 'keys' }, T('keys_list').flatMap(([k, d]) => [h('dt', { text: k }), h('dd', { text: d })])),
        h('div', { class: 'row end' }, h('button', { type: 'button', class: 'primary', text: T('close'), onclick: close }))
      )
    }
  })
}

export function openAboutDialog(T) {
  openDialog({
    title: T('about_title'),
    build(body, close) {
      body.append(
        h('p', { class: 'lead', text: T('about_lead') }),
        h('dl', { class: 'keys' }, T('about_list').flatMap(([k, d]) => [h('dt', { text: k }), h('dd', { text: d })])),
        // the OpenCascade notice, the replaceable file and the source offer belong to the full edition; the small one has no OpenCascade and says what it leaves out
        ...(edition.precise
          ? [h('div', { class: 'note-box', text: T('about_occt') }), h('p', { class: 'lead', id: 'about-swap', text: T('about_swap') }), h('div', { class: 'note-box', id: 'about-offer', text: T('about_offer') })]
          : [h('p', { class: 'lead', id: 'about-precise', text: T('about_precise') })]),
        h('p', { class: 'lead', text: T('about_files') }),
        h('div', { class: 'row end' }, h('button', { type: 'button', class: 'primary', text: T('close'), onclick: close }))
      )
    }
  })
}
