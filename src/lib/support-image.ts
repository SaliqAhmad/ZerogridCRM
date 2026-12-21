// Flatten transparency and strip original metadata before sending.
export async function encodeSupportImage(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Cannot open this image. Try a different photo.");
  });
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare this photo.");
    for (const edge of [1920, 1440, 1080, 800]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
      if (jpeg?.startsWith("/9j/") && jpeg.length <= 900000) return jpeg;
    }
    throw new Error("Try a smaller photo.");
  } finally {
    bitmap.close();
  }
}
