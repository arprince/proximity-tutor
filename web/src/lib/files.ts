export function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(String(reader.result).split(",")[1] ?? "");
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("That file couldn't be read."));
    };
    reader.readAsDataURL(file);
  });
}
