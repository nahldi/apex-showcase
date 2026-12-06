   
                                                         
  
                                                                               
                                                                               
                                                                                
                                                                                
                                                           
   
export function stagePercentFromUpdaterState(state: {
  bytesDone?: unknown;
  bytesTotal?: unknown;
  filesDone?: unknown;
  filesTotal?: unknown;
}): number | null {
  const bytesTotal = Number(state.bytesTotal);
  const bytesDone = Number(state.bytesDone);
  const filesTotal = Number(state.filesTotal);
  const filesDone = Number(state.filesDone);
  const ratio = Number.isFinite(bytesTotal) && bytesTotal > 0 && Number.isFinite(bytesDone)
    ? bytesDone / bytesTotal
    : Number.isFinite(filesTotal) && filesTotal > 0 && Number.isFinite(filesDone)
      ? filesDone / filesTotal
      : null;
  if (ratio === null || !Number.isFinite(ratio)) return null;
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}
