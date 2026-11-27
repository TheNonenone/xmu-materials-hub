/** 读文件为 dataURL，供头像 / 预览图上传使用 */
export function readImageAsDataUrl(file: File, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('只支持 PNG / JPEG / WebP 图片'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`图片不能超过 ${Math.round(maxBytes / 1024)}KB`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}
