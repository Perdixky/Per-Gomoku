import React from 'react';
import { X } from 'lucide-react';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#191B1F] border border-stone-200 dark:border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-zinc-800">
          <h2
            id="rules-modal-title"
            className="font-display text-lg font-bold text-[#1A1917] dark:text-white"
          >
            规则说明与 P2P 架构
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="p-1.5 rounded-lg text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5 max-h-[75vh] overflow-y-auto thin-scrollbar text-sm text-stone-600 dark:text-zinc-300 leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#1A1917] dark:text-white">
              01. 基本胜负规则
            </h3>
            <p>
              标准 15×15 棋盘，黑方先行、白方后行。率先在横、竖或两条斜向连成五枚同色棋子者获胜。
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#1A1917] dark:text-white">
              02. 自由五子与连珠禁手
            </h3>
            <p>
              <strong>自由五子</strong>：双方无禁手限制，连成五子或以上即胜。
            </p>
            <p>
              <strong>连珠禁手</strong>：为平衡黑棋先手优势，仅对黑方生效。黑方禁止走出<strong>三三禁手</strong>（同时形成两个活三）、<strong>四四禁手</strong>（同时形成两个冲四或活四）与<strong>长连禁手</strong>（连成六子及以上）。若黑方落子直接形成恰好五连，则获胜优先于禁手。开启连珠规则后，棋盘会在黑方回合自动以红色叉号标出所有禁手交叉点。
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#1A1917] dark:text-white">
              03. 去中心化点对点通信原理
            </h3>
            <p>
              本应用无需任何自建游戏后端服务器。联机对战基于 <strong>PeerJS</strong> 与原生浏览器 <strong>WebRTC DataChannel</strong> 实现：建立握手后，落子指令、实时光标、悔棋协商、步时同步与对话消息均在双方浏览器之间加密直传，延迟极低且完全保护隐私。
            </p>
            <p>
              如处于无法访问公共信令节点的受限网络，可随时切换至「无信令直连」模式，通过手动交换一次 WebRTC SDP 凭据实现 100% 零服务器直连。
            </p>
          </section>
        </div>

        <div className="px-6 py-3.5 border-t border-stone-100 dark:border-zinc-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
};
