import html2canvas from 'html2canvas-pro';
import jsPDF from 'jspdf';

/**
 * Verilen DOM elementinin ekran görüntüsünü alır ve panoya kopyalar.
 * Başarı veya hata durumunda callback çağırır.
 */
export async function copyResultAsImage(
  elementId: string,
  onSuccess: () => void,
  onError: (err: unknown) => void
): Promise<void> {
  const element = document.getElementById(elementId);
  if (!element) {
    onError(new Error(`Element bulunamadı: #${elementId}`));
    return;
  }

  try {
    const canvas = await html2canvas(element, {
      backgroundColor: '#020617', // slate-950
      scale: 2, // retina kalitesi
      useCORS: true,
      logging: false,
    });

    canvas.toBlob(async (blob) => {
      if (!blob) {
        onError(new Error('Görüntü oluşturulamadı.'));
        return;
      }
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob }),
        ]);
        onSuccess();
      } catch (err) {
        // Clipboard API yoksa dosyayı indir
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'sigorta-odeme-analizi.png';
        a.click();
        URL.revokeObjectURL(url);
        onSuccess();
      }
    }, 'image/png');
  } catch (err) {
    onError(err);
  }
}

/**
 * Verilen DOM elementini PDF olarak indirir.
 */
export async function exportResultAsPDF(
  elementId: string,
  onSuccess: () => void,
  onError: (err: unknown) => void
): Promise<void> {
  const element = document.getElementById(elementId);
  if (!element) {
    onError(new Error(`Element bulunamadı: #${elementId}`));
    return;
  }

  try {
    const canvas = await html2canvas(element, {
      backgroundColor: '#020617', // slate-950
      scale: 2,
      useCORS: true,
      logging: false,
    });

    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({
      orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
      unit: 'px',
      format: [canvas.width / 2, canvas.height / 2],
    });

    pdf.addImage(imgData, 'PNG', 0, 0, canvas.width / 2, canvas.height / 2);
    pdf.save('sigorta-odeme-analizi.pdf');
    onSuccess();
  } catch (err) {
    onError(err);
  }
}
