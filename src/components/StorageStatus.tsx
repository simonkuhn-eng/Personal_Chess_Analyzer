import { useStorageProblem } from '../hooks/useStorageProblem';
import { retryLearningWrites, snapshotLearningStorage } from '../utils/learningStorage';
import { useState } from 'react';

export function StorageStatus() {
  const problem = useStorageProblem();
  const [exportError, setExportError] = useState<string | null>(null);
  if (!problem) return null;
  const download = async () => {
    if (window.electronAPI?.data.exportData) {
      try { await window.electronAPI.data.exportData(snapshotLearningStorage()); setExportError(null); }
      catch (error) { setExportError(error instanceof Error ? error.message : 'Export fehlgeschlagen.'); }
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshotLearningStorage(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'chess-lernhistorie-rettung.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="storage-status" role="alert">
    <span>Lernstand nicht gespeichert. Er bleibt vorläufig in dieser App-Sitzung erhalten. Vor dem Schließen erneut speichern oder exportieren. {exportError}</span>
    <button className="btn-secondary" onClick={retryLearningWrites}>Erneut speichern</button>
    <button className="btn-secondary" onClick={download}>Lernstand retten</button>
  </div>;
}
