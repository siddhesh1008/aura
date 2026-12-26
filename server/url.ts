/** Turns what people type ("192.168.1.20") into the address of the server. */
export function normalizeUrl(input: unknown): string {
  const text = typeof input === 'string' ? input.trim() : ''
  if (!text) throw new Error('Enter the address you use to open Home Assistant.')
  const typedScheme = /^https?:\/\//i.test(text)
  if (!typedScheme && text.includes('://')) throw new Error('Start the address with http:// or https://.')
  let url: URL
  try { url = new URL(typedScheme ? text : `http://${text}`) } catch { throw new Error('That address doesn’t look right. Try something like http://192.168.1.20:8123.') }
  if (url.username || url.password) throw new Error('Leave your username and password out of the address. You sign in on the next page.')
  if (!typedScheme) {
    const local = !url.hostname.includes('.') || url.hostname.endsWith('.local') || /^[\d.]+$/.test(url.hostname) || url.hostname.startsWith('[')
    if (!local) url.protocol = 'https:'
    else if (!url.port) url.port = '8123'
  }
  return url.origin
}
