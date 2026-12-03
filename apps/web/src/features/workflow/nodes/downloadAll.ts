/**
 * 一次点击下载多个产物：逐个创建隐藏 <a download> 触发浏览器下载。
 * 第一张在用户手势内同步触发，其余按序延后，避免同帧多个下载被浏览器拦截。
 */
export function downloadAll(urls: string[], intervalMs = 200): void {
  urls.forEach((url, index) => {
    const trigger = () => {
      const link = document.createElement("a");
      link.href = url;
      link.download = "";
      document.body.appendChild(link);
      link.click();
      link.remove();
    };
    if (index === 0) trigger();
    else window.setTimeout(trigger, index * intervalMs);
  });
}
