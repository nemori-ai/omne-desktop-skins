// `unavailable` at once is what the host's always-there client answers while this plugin's own protocol is not on the
// client yet: the page can come first and the protocol a little later. Nothing was sent, so asking again is safe for
// every operation. Patience counts the calls' own time: a read the host already asked again for a while is not asked
// again here. Any other answer is final.
export const PATIENCE_MS = 15_000
const WAITS = [250, 500, 1000, 2000, 4000]
const pause = ms => new Promise(done => setTimeout(done, ms))

export async function ask(port, operation, body, { patienceMs = PATIENCE_MS, now = Date.now, sleep = pause } = {}) {
  const started = now()
  let answer = await port[operation](body)
  for (let tries = 0; answer?.outcome === 'unavailable'; tries++) {
    const wait = WAITS[Math.min(tries, WAITS.length - 1)]
    if (now() + wait - started > patienceMs) break
    await sleep(wait)
    answer = await port[operation](body)
  }
  if (answer?.outcome !== 'succeeded') throw new Error(answer?.body?.message ?? `DreamSkin 服务暂不可用（${answer?.outcome ?? '未收到结果'}）`)
  const payload = JSON.parse(answer.body.json)
  if (payload.error) throw new Error(payload.error.message ?? payload.error.code ?? 'DreamSkin 服务失败')
  return payload
}
