// Manual SDP cannot trickle candidates later: never export a partially gathered SDP.
export function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 20000,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('连接已取消'));
      return;
    }
    if (pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    if (pc.signalingState === 'closed') {
      reject(new Error('连接已取消'));
      return;
    }
    const finish = (error?: Error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      pc.removeEventListener('signalingstatechange', onClosed);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish(new Error('连接已取消'));
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate) finish();
    };
    const onClosed = () => {
      if (pc.signalingState === 'closed') finish(new Error('连接已取消'));
    };
    const timer = setTimeout(
      () =>
        finish(
          new Error('ICE 候选收集超时，请检查 STUN/TURN 可达性后重新生成凭据。')
        ),
      timeoutMs
    );
    signal?.addEventListener('abort', onAbort, { once: true });
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
    pc.addEventListener('signalingstatechange', onClosed);
  });
}

export type ConnectionRoute = 'unknown' | 'direct' | 'relay';

export async function getConnectionRoute(
  pc: RTCPeerConnection
): Promise<ConnectionRoute> {
  const stats = await pc.getStats();
  let pair: RTCStats | undefined;
  stats.forEach((report) => {
    if (report.type === 'transport' && report.selectedCandidatePairId)
      pair = stats.get(report.selectedCandidatePairId);
  });
  if (!pair)
    stats.forEach((report) => {
      if (
        report.type === 'candidate-pair' &&
        report.state === 'succeeded' &&
        report.nominated
      )
        pair = report;
    });
  if (!pair) return 'unknown';
  const selected = pair as RTCIceCandidatePairStats;
  const local = stats.get(selected.localCandidateId);
  const remote = stats.get(selected.remoteCandidateId);
  if (local?.candidateType === 'relay' || remote?.candidateType === 'relay')
    return 'relay';
  return local && remote ? 'direct' : 'unknown';
}
