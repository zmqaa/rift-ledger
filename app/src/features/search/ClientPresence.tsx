import { useEffect, useState } from "react";
import { desktop } from "../../ipc/client";
import type { ClientPresence as Presence } from "../../ipc/types";

const labels: Record<Presence, string> = {
  running: "客户端运行中",
  notDetected: "未检测到客户端",
  multipleClients: "检测到多个客户端",
  unavailable: "客户端状态不可用",
};

export function ClientPresence() {
  const [presence, setPresence] = useState<Presence | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      const status = await desktop.detectClient().catch((): Presence => "unavailable");
      if (active) {
        setPresence(status);
        timer = window.setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const label = presence ? labels[presence] : "正在检测客户端";
  return <span className="region-label" role="status" data-presence={presence}
    title={`${label}。只检测当前 Windows 会话。登录状态和区服尚未验证。`}>
    <span className="presence-dot" aria-hidden="true" />
    <span>{label}</span>
  </span>;
}
