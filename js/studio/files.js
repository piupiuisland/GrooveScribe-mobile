// Handing a file to the user: the share sheet where there is one (iPhone:
// Save to Files, AirDrop, Mail, Print, …), otherwise a download.

/** Save `file` through a temporary download link. */
export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Share `file`, or download it where files can't be shared.
 * @returns {Promise<'shared' | 'cancelled' | 'downloaded' | 'needs-tap'>}
 *   'needs-tap': the browser refused to open the share sheet because too much
 *   time passed since the tap (e.g. while the file was being made); call
 *   shareFile again from a new tap.
 */
export async function shareOrDownload(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      if (error?.name === 'NotAllowedError') return 'needs-tap';
    }
  }
  downloadFile(file);
  return 'downloaded';
}

/**
 * Show the page's "file ready" sheet (#fileReady); its button is a fresh tap,
 * which the share sheet needs after slow work. Resolves when it closes.
 */
export function askToShare(file) {
  const dialog = document.getElementById('fileReady');
  document.getElementById('fileReadyTitle').textContent = file.name;
  return new Promise((resolve) => {
    document.getElementById('fileReadyShare').onclick = async () => {
      dialog.close();
      try {
        await navigator.share({ files: [file], title: file.name });
      } catch {
        // cancelled
      }
    };
    dialog.addEventListener('close', () => resolve(), { once: true });
    dialog.showModal();
  });
}
