import assert from 'node:assert/strict'

export function verifyPanelPrompt(prompt,scene,panel) {
  const anchor=scene.locationAnchorEn.trim()
  const offset=prompt.indexOf(anchor)
  assert.ok(offset>0 && offset===prompt.lastIndexOf(anchor) && prompt.endsWith(anchor),'Expected one full trailing anchor')
  const subject=prompt.split(',')[0].trim()
  assert.match(subject,/^(?:no humans|\d+(?:boy|girl)s?)$/i)
  const action=panel.prompt.split(',').map(t=>t.trim()).find(t=>t &&
    !/^(?:no humans|solo|\d+(?:boy|girl)s?|male focus|female focus|masterpiece|best quality|no text)$/i.test(t))?.slice(0,24)
  const at=prompt.indexOf(action)
  assert.ok(action && at>=subject.length && at<offset,'Expected subject, then action, then location')
  assert.ok(prompt.length<=2450)
}
