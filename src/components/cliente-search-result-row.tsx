import { useEffect, useState, type RefObject } from "react";
import {
  ArrowRight,
  Calendar,
  Check,
  ClipboardCopy,
  Clock,
  Copy,
  Hash,
  KeyRound,
  MessageCircle,
  RefreshCw,
  Server,
  Tv,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  comprovanteVencimentoMultiContasTextoFormatado,
  comprovanteVencimentoTextoFormatado,
  encontrarContasVinculadas,
  getClientCredentials,
  montarTextoCredenciais,
} from "@/lib/comprovante-vencimento-generator";
import {
  formatDateBR,
  formatDateTimeBR,
  getValidadeMeta,
  isClienteAtivo,
  isClienteVencido,
  statusMeta,
  whatsappLink,
  type ClienteDestino,
} from "@/lib/iptv";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export const SEARCH_ROW_HOVER_CLASS =
  "border-l-4 border-l-transparent transition-all duration-150 hover:bg-sky-500/15 hover:border-l-sky-400 hover:ring-1 hover:ring-inset hover:ring-sky-400/50 hover:shadow-[inset_0_0_24px_rgba(56,189,248,0.14)]";

export const SEARCH_ROW_ACTIVE_CLASS =
  "bg-sky-500/20 border-l-sky-400 ring-1 ring-inset ring-sky-400/60 shadow-[inset_0_0_24px_rgba(56,189,248,0.18)]";

export type BalloonLayout = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

/**
 * Calcula dimensões responsivas para o balão de busca ocupar quase toda a largura e
 * altura disponível da tela (respeitando sidebar e teclado virtual no mobile).
 */
export function useViewportBalloonLayout(
  anchorRef: RefObject<HTMLElement | null>,
  open: boolean
): BalloonLayout | null {
  const [layout, setLayout] = useState<BalloonLayout | null>(null);

  useEffect(() => {
    if (!open || typeof window === "undefined") {
      setLayout(null);
      return;
    }

    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const aRect = anchor.getBoundingClientRect();
      const vv = window.visualViewport;
      const vw = vv?.width ?? window.innerWidth;
      const vh = vv?.height ?? window.innerHeight;
      const offsetTop = vv?.offsetTop ?? 0;

      const mainEl = anchor.closest("main");
      const mRect = mainEl?.getBoundingClientRect();
      const isDesktop = vw >= 768;
      const sidePad = isDesktop ? 16 : 10;

      const leftBound =
        isDesktop && mRect ? Math.max(sidePad, Math.round(mRect.left + 12)) : sidePad;
      const rightBound =
        isDesktop && mRect ? Math.min(vw - sidePad, Math.round(mRect.right - 12)) : vw - sidePad;

      const top = Math.max(
        offsetTop + 8,
        Math.min(Math.round(aRect.bottom + 8), offsetTop + vh - 220)
      );
      const width = Math.max(280, rightBound - leftBound);
      const maxHeight = Math.max(220, Math.round(offsetTop + vh - top - (isDesktop ? 16 : 10)));

      setLayout({ top, left: leftBound, width, maxHeight });
    };

    update();

    const mainEl = anchorRef.current?.closest("main") ?? null;
    const ro = typeof ResizeObserver !== "undefined" && mainEl ? new ResizeObserver(update) : null;
    if (ro && mainEl) ro.observe(mainEl);

    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, [anchorRef, open]);

  return layout;
}

export async function copiarCampoCliente(valor: any, label: string) {
  const texto = String(valor ?? "").trim();
  if (!texto) {
    toast.error(`Sem ${label.toLowerCase()} para copiar`);
    return false;
  }
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${label} copiado!`);
    return true;
  } catch {
    toast.error(`Não foi possível copiar ${label.toLowerCase()}`);
    return false;
  }
}

export async function copiarComprovanteCliente(
  c: any,
  allClientes: any[],
  forceSingle = false
) {
  const contas = forceSingle ? [c] : encontrarContasVinculadas(c, allClientes);
  const ids = contas.map((item) => item.id).filter(Boolean);
  let ultimasPorConta: Map<string, any> | null = null;
  let ultima: any = null;
  if (ids.length > 0) {
    try {
      const { data } = await supabase
        .from("historico_renovacoes")
        .select("cliente_id, created_at, vencimento_novo, dias_adicionados, status")
        .in("cliente_id", ids)
        .order("created_at", { ascending: false });
      const map = new Map<string, any>();
      for (const row of data ?? []) {
        if ((row as any).status === "cancelada") continue;
        if (row.cliente_id && !map.has(row.cliente_id)) {
          map.set(row.cliente_id, row);
        }
      }
      ultimasPorConta = map;
      ultima = map.get(c.id) ?? (map.size > 0 ? Array.from(map.values())[0] : null);
    } catch {
      // ignora erro de rede ao buscar último horário
    }
  }

  const msg =
    contas.length > 1
      ? comprovanteVencimentoMultiContasTextoFormatado(contas, ultimasPorConta ?? ultima)
      : comprovanteVencimentoTextoFormatado(c, ultimasPorConta?.get(c.id) ?? ultima);

  try {
    await navigator.clipboard.writeText(msg);
    toast.success(
      contas.length > 1
        ? `Comprovante coletivo copiado (${contas.length} contas)!`
        : "Comprovante copiado!"
    );
  } catch {
    toast.error("Não foi possível copiar o comprovante");
  }
}

function useCopyFeedback() {
  const [copied, setCopied] = useState(false);

  async function triggerCopy(value: string, label: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    const ok = await copiarCampoCliente(value, label);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
  }

  return { copied, triggerCopy };
}

function CopyChip({
  label,
  value,
  renderedValue,
  copyValue,
  icon,
  className,
}: {
  label: string;
  value: string;
  renderedValue?: React.ReactNode;
  copyValue?: string;
  icon?: React.ReactNode;
  className?: string;
}) {
  const { copied, triggerCopy } = useCopyFeedback();

  return (
    <button
      type="button"
      onClick={(e) => void triggerCopy(copyValue ?? value, label, e)}
      title={`Copiar ${label}: ${value}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/70 hover:bg-accent hover:border-primary/40 px-2 py-0.5 text-xs transition-colors cursor-pointer max-w-full",
        className
      )}
    >
      {icon}
      <span className="text-muted-foreground text-[10px] uppercase tracking-wide shrink-0">
        {label}:
      </span>
      <span className="font-medium truncate">{renderedValue ?? value}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400 shrink-0" />
      ) : (
        <Copy className="h-3 w-3 opacity-60 shrink-0" />
      )}
    </button>
  );
}

/**
 * Formata o texto de validade destacando em vermelho os dias vencidos,
 * em amarelo "Vence hoje" e em verde os dias restantes para vencer,
 * padronizando com as cores dos botões VENCIDO / VENCE HOJE / ATIVO.
 */
function renderValidadeChipValue(dias: number): React.ReactNode {
  if (dias < 0) {
    const abs = Math.abs(dias);
    const diaPalavra = abs === 1 ? "dia" : "dias";
    return (
      <>
        Vencido há <span className="font-extrabold text-red-600 dark:text-red-500">{abs}</span> {diaPalavra}
      </>
    );
  }
  if (dias === 0) {
    return <span className="font-extrabold text-amber-600 dark:text-amber-500">Vence hoje</span>;
  }
  if (dias === 1) {
    return (
      <>
        Falta <span className="font-extrabold text-emerald-600 dark:text-emerald-500">1</span> dia (amanhã)
      </>
    );
  }
  return (
    <>
      Faltam <span className="font-extrabold text-emerald-600 dark:text-emerald-500">{dias}</span> dias
    </>
  );
}

function DateHighlightButton({
  icon,
  label,
  value,
  copyValue,
  containerClassName,
  valueClassName,
  title,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  copyValue?: string;
  containerClassName?: string;
  valueClassName?: string;
  title?: string;
}) {
  const { copied, triggerCopy } = useCopyFeedback();
  const targetCopy = (copyValue ?? value).trim();
  const canCopy = Boolean(targetCopy && targetCopy !== "-");

  if (!canCopy) {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 max-w-full",
          containerClassName
        )}
      >
        {icon}
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground shrink-0">
          {label}:
        </span>
        <span className={cn("font-bold tabular-nums truncate", valueClassName)}>
          {value}
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => void triggerCopy(targetCopy, label, e)}
      title={title ?? `Copiar ${label}: ${value}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 transition-colors cursor-pointer max-w-full hover:brightness-110",
        containerClassName
      )}
    >
      {icon}
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground shrink-0">
        {label}:
      </span>
      <span className={cn("font-extrabold tabular-nums truncate", valueClassName)}>
        {value}
      </span>
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
      ) : (
        <Copy className="h-3 w-3 opacity-70 shrink-0" />
      )}
    </button>
  );
}

export function VencimentoCopyPill({
  dataVencimento,
}: {
  dataVencimento: string | Date | null | undefined;
}) {
  const validade = getValidadeMeta(dataVencimento);
  const { copied, triggerCopy } = useCopyFeedback();

  if (!dataVencimento) return <>-</>;

  return (
    <button
      type="button"
      onClick={(e) => void triggerCopy(validade.dataFormatada, "Vencimento", e)}
      title={`Copiar vencimento (${validade.dataFormatada} • ${validade.validadeLabel})`}
      className="group inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums text-foreground hover:bg-accent transition-colors cursor-pointer whitespace-nowrap"
    >
      <span>{validade.dataFormatada}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-500 shrink-0" />
      ) : (
        <Copy className="h-2.5 w-2.5 opacity-0 group-hover:opacity-70 transition-opacity shrink-0" />
      )}
    </button>
  );
}

export function ValidadeDiasPill({
  dataVencimento,
  showVerboseVencido = false,
}: {
  dataVencimento: string | Date | null | undefined;
  showVerboseVencido?: boolean;
}) {
  const validade = getValidadeMeta(dataVencimento);
  if (validade.dias === null) return <>-</>;

  const text =
    showVerboseVencido && validade.dias < 0
      ? (() => {
          const abs = Math.abs(validade.dias);
          return `${abs} ${abs === 1 ? "dia" : "dias"}`;
        })()
      : validade.dias === 0
      ? "HOJE"
      : `${validade.dias}d`;

  return (
    <span
      title={validade.validadeLabel}
      className={cn(
        "text-xs font-bold tabular-nums whitespace-nowrap",
        validade.dateTextClass
      )}
    >
      {text}
    </span>
  );
}

export function ClienteValidadeBanner({
  cliente,
  className,
}: {
  cliente: any;
  variant?: "compact" | "hero";
  className?: string;
}) {
  const validade = getValidadeMeta(cliente?.data_vencimento);

  return (
    <div
      className={cn(
        "rounded-lg border border-border/70 bg-muted/25 p-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2",
        className
      )}
    >
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Data de Vencimento
        </span>
        <DateHighlightButton
          icon={<Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
          label="Vencimento"
          value={cliente?.data_vencimento ? validade.dataFormatada : "Sem data"}
          copyValue={cliente?.data_vencimento ? validade.dataFormatada : ""}
          containerClassName="border-border/60 bg-background/80 justify-between w-full py-1"
          valueClassName="text-sm text-foreground"
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Situação de Validade
        </span>
        <DateHighlightButton
          icon={<Clock className={cn("h-3.5 w-3.5 shrink-0", validade.dateTextClass)} />}
          label="Validade"
          value={validade.validadeLabel}
          copyValue={validade.dias !== null ? validade.validadeLabel : ""}
          containerClassName={cn(validade.pillClass, "justify-between w-full py-1")}
          valueClassName="text-xs sm:text-sm"
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Data de Início
        </span>
        <DateHighlightButton
          icon={<Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
          label="Início"
          value={cliente?.data_inicio ? formatDateBR(cliente.data_inicio) : "-"}
          copyValue={cliente?.data_inicio ? formatDateBR(cliente.data_inicio) : ""}
          containerClassName="border-border/60 bg-background/80 justify-between w-full py-1"
          valueClassName="text-sm text-foreground"
        />
      </div>

      {cliente?.deleted_at && (
        <div className="sm:col-span-3 pt-0.5">
          <DateHighlightButton
            icon={<Clock className="h-3.5 w-3.5 shrink-0 text-orange-400" />}
            label="Excluído em"
            value={formatDateTimeBR(cliente.deleted_at)}
            copyValue={formatDateTimeBR(cliente.deleted_at)}
            containerClassName="border-orange-500/40 bg-orange-500/10 text-orange-400"
            valueClassName="text-xs text-orange-300"
          />
        </div>
      )}
    </div>
  );
}

type ClienteSearchResultRowProps = {
  cliente: any;
  destino: ClienteDestino;
  allClientes: any[];
  isCurrentTab?: boolean;
  isHighlighted?: boolean;
  navigateLabel?: string;
  onNavigate: () => void;
  onRenovar?: (cliente: any) => void;
};

export function ClienteSearchResultRow({
  cliente: c,
  destino,
  allClientes,
  isCurrentTab = false,
  isHighlighted = false,
  navigateLabel,
  onNavigate,
  onRenovar,
}: ClienteSearchResultRowProps) {
  const validade = getValidadeMeta(c.data_vencimento);
  const creds = getClientCredentials(c);
  const contasVinculadas = encontrarContasVinculadas(c, allClientes, true);
  const isMulti = contasVinculadas.length > 1;

  const stBadge = c.deleted_at
    ? { label: "EXCLUÍDO", color: "bg-orange-600 text-white border-orange-500 shadow-xs font-extrabold" }
    : isClienteVencido(c)
    ? { label: "VENCIDO", color: "bg-red-600 text-white border-red-500 shadow-xs font-extrabold" }
    : isClienteAtivo(c) && validade.dias === 0
    ? { label: "VENCE HOJE", color: "bg-amber-500 text-slate-950 border-amber-400 shadow-xs font-extrabold" }
    : isClienteAtivo(c)
    ? { label: "ATIVO", color: "bg-emerald-600 text-white border-emerald-500 shadow-xs font-extrabold" }
    : { ...statusMeta(c.status), color: "border-border/70 bg-muted/60 text-foreground font-semibold" };

  const actionText = navigateLabel ?? (isCurrentTab ? "Localizar" : "Ir para aba");

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onNavigate}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onNavigate();
        }
      }}
      title="Clique em qualquer parte para abrir o cliente na aba correspondente"
      className={cn(
        "group p-2.5 sm:px-4 sm:py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 cursor-pointer",
        SEARCH_ROW_HOVER_CLASS,
        isHighlighted && SEARCH_ROW_ACTIVE_CLASS
      )}
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* Linha 1: Nome copiável + status em destaque principal (Ativo / Vence Hoje / Vencido) + localização */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-sm sm:text-base text-foreground group-hover:text-primary transition-colors text-left">
            {c.nome}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void copiarCampoCliente(c.nome, "Nome");
            }}
            title="Copiar nome do cliente"
            aria-label={`Copiar nome de ${c.nome}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border/60 bg-background/70 hover:bg-accent hover:border-primary/40 text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          >
            <Copy className="h-3 w-3" />
          </button>
          <Badge variant="outline" className={cn("text-[11px] px-2.5 py-0.5 tracking-wide", stBadge.color)}>
            {stBadge.label}
          </Badge>
          {isMulti && (
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-border/70 text-muted-foreground">
              {contasVinculadas.length} Contas
            </Badge>
          )}
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-border/70 text-muted-foreground">
            {isCurrentTab ? `${destino.label} (aba atual)` : destino.label}
          </Badge>
        </div>

        {/* Linha 2: Resumo compacto padrão (Código, Servidor, App, Vencimento, Validade) */}
        <div className="flex items-center flex-wrap gap-1.5">
          {c.codigo_cliente && (
            <CopyChip
              label="Código"
              value={String(c.codigo_cliente).toUpperCase()}
              icon={<Hash className="h-3 w-3 text-primary shrink-0" />}
              className="font-mono"
            />
          )}
          {c.servidor?.nome && (
            <CopyChip
              label="Servidor"
              value={c.servidor.nome}
              icon={<Server className="h-3 w-3 text-muted-foreground shrink-0" />}
            />
          )}
          {c.aplicativo && (
            <CopyChip
              label="App"
              value={c.aplicativo}
              icon={<Tv className="h-3 w-3 text-muted-foreground shrink-0" />}
            />
          )}
          {c.data_vencimento && (
            <CopyChip
              label="Vencimento"
              value={validade.dataFormatada}
              copyValue={validade.dataFormatada}
              icon={<Calendar className="h-3 w-3 text-muted-foreground shrink-0" />}
              className="tabular-nums"
            />
          )}
          {validade.dias !== null && (
            <CopyChip
              label="Validade"
              value={validade.validadeLabel}
              renderedValue={renderValidadeChipValue(validade.dias)}
              copyValue={validade.validadeLabel}
              icon={<Clock className="h-3 w-3 text-muted-foreground shrink-0" />}
              className="tabular-nums"
            />
          )}
          {c.deleted_at && (
            <CopyChip
              label="Excluído em"
              value={formatDateTimeBR(c.deleted_at)}
            />
          )}
        </div>
      </div>

      {/* Barra de ações rápidas (estilo padrão, sem Nome e sem Ficha) */}
      <div className="flex items-center flex-wrap justify-end gap-1.5 shrink-0 pt-1.5 lg:pt-0 border-t border-border/40 lg:border-t-0">
        <Button
          type="button"
          size="sm"
          variant="outline"
          title={isMulti ? "Copiar comprovante individual" : "Copiar comprovante"}
          onClick={(e) => {
            e.stopPropagation();
            void copiarComprovanteCliente(c, allClientes, true);
          }}
          className="h-7 px-2.5 text-xs gap-1"
        >
          <ClipboardCopy className="h-3.5 w-3.5" />
          <span>Comprovante</span>
        </Button>

        {isMulti && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title={`Copiar comprovante coletivo (${contasVinculadas.length} contas)`}
            onClick={(e) => {
              e.stopPropagation();
              void copiarComprovanteCliente(c, allClientes, false);
            }}
            className="h-7 px-2.5 text-xs gap-1"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            <span>Coletivo ({contasVinculadas.length})</span>
          </Button>
        )}

        {(creds.usuario || creds.senha || creds.mac || creds.device) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Copiar dados de acesso / credenciais"
            onClick={(e) => {
              e.stopPropagation();
              void copiarCampoCliente(montarTextoCredenciais(c), "Credenciais");
            }}
            className="h-7 px-2.5 text-xs gap-1"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Credenciais</span>
          </Button>
        )}

        {c.telefone && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Abrir WhatsApp"
            onClick={(e) => {
              e.stopPropagation();
              window.open(whatsappLink(c.telefone), "_blank");
            }}
            className="h-7 px-2.5 text-xs gap-1"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">WhatsApp</span>
          </Button>
        )}

        {!c.deleted_at && onRenovar && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Renovar / acrescentar dias ao cliente"
            onClick={(e) => {
              e.stopPropagation();
              onRenovar(c);
            }}
            className="h-7 px-2.5 text-xs gap-1 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/15 hover:text-emerald-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Renovar</span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          title="Ir para o cadastro do cliente"
          onClick={(e) => {
            e.stopPropagation();
            onNavigate();
          }}
          className="h-7 px-2.5 text-xs gap-1 font-semibold"
        >
          <span>{actionText}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
