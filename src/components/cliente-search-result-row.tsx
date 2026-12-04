import { useEffect, useState, type RefObject } from "react";
import {
  ArrowRight,
  Calendar,
  Check,
  ClipboardCopy,
  Clock,
  Copy,
  KeyRound,
  MessageCircle,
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
  getClienteDestino,
  getValidadeMeta,
  isClienteAtivo,
  isClienteVencido,
  normalizeSearchText,
  statusMeta,
  whatsappLink,
  type ClienteDestino,
  type ClienteSearchAccount,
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
  let ultima: any = null;
  if (ids.length > 0) {
    try {
      const { data } = await supabase
        .from("historico_renovacoes")
        .select("created_at, vencimento_novo, dias_adicionados")
        .in("cliente_id", ids)
        .order("created_at", { ascending: false })
        .limit(1);
      ultima = data && data.length > 0 ? data[0] : null;
    } catch {
      // ignora erro de rede ao buscar último horário
    }
  }

  const msg =
    contas.length > 1
      ? comprovanteVencimentoMultiContasTextoFormatado(contas, ultima)
      : comprovanteVencimentoTextoFormatado(c, ultima);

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
  copyValue,
  icon,
  className,
}: {
  label: string;
  value: string;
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
      <span className="font-medium truncate">{value}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400 shrink-0" />
      ) : (
        <Copy className="h-3 w-3 opacity-60 shrink-0" />
      )}
    </button>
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

function getClienteStatusBadge(c: any, dias: number | null) {
  if (c?.deleted_at) {
    return { label: "EXCLUÍDO", color: "bg-orange-600 text-white border-orange-500 shadow-xs font-extrabold" };
  }
  if (isClienteVencido(c)) {
    return { label: "VENCIDO", color: "bg-red-600 text-white border-red-500 shadow-xs font-extrabold" };
  }
  if (isClienteAtivo(c) && dias === 0) {
    return { label: "VENCE HOJE", color: "bg-amber-500 text-slate-950 border-amber-400 shadow-xs font-extrabold" };
  }
  if (isClienteAtivo(c)) {
    return { label: "ATIVO", color: "bg-emerald-600 text-white border-emerald-500 shadow-xs font-extrabold" };
  }
  return { ...statusMeta(c?.status), color: "border-border/70 bg-muted/60 text-foreground font-semibold" };
}

type ClienteSearchResultRowProps = {
  cliente: any;
  displayNome?: string;
  contas?: ClienteSearchAccount[];
  destino: ClienteDestino;
  allClientes: any[];
  isCurrentTab?: boolean;
  isHighlighted?: boolean;
  navigateLabel?: string;
  onNavigate: (targetCliente?: any, targetDestino?: ClienteDestino) => void;
};

export function ClienteSearchResultRow({
  cliente: c,
  displayNome,
  contas,
  destino,
  allClientes,
  isCurrentTab = false,
  isHighlighted = false,
  navigateLabel,
  onNavigate,
}: ClienteSearchResultRowProps) {
  const sortedContas: ClienteSearchAccount[] =
    contas && contas.length > 0 ? contas : [{ cliente: c, destino }];
  const primaryValidade = getValidadeMeta(c.data_vencimento);
  const creds = getClientCredentials(c);
  const contasAtivasVinculadas = encontrarContasVinculadas(c, allClientes, true);
  const hasColetivo = contasAtivasVinculadas.length > 1;
  const totalContas = sortedContas.length;
  const isMulti = totalContas > 1;
  const nomeExibido = displayNome || c.nome;
  const normHeaderNome = normalizeSearchText(nomeExibido).trim();

  const stBadge = getClienteStatusBadge(c, primaryValidade.dias);
  const actionText = navigateLabel ?? (isCurrentTab ? "Localizar" : "Ir para aba");

  function resolveClickDestino(contaDestino: ClienteDestino): ClienteDestino {
    // Se o cliente tem contas mistas (Ativos + Vencidos) e o grupo leva para "todos_cadastros",
    // preserva esse filtro amplo para todas as contas aparecerem juntas na aba.
    if (destino.to === "/clientes" && destino.filtro === "todos_cadastros") {
      return destino;
    }
    return contaDestino;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onNavigate(c, destino)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onNavigate(c, destino);
        }
      }}
      title="Clique em qualquer parte para abrir o cadastro do cliente e todas as suas contas"
      className={cn(
        "group p-2.5 sm:px-4 sm:py-2.5 flex flex-col gap-2 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
        SEARCH_ROW_HOVER_CLASS,
        isHighlighted && SEARCH_ROW_ACTIVE_CLASS
      )}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          {/* Linha 1: Nome único + cópia + status principal + quantidade de contas + localização */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-sm sm:text-base text-foreground group-hover:text-primary transition-colors">
              {nomeExibido}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void copiarCampoCliente(nomeExibido, "Nome");
              }}
              title="Copiar nome do cliente"
              aria-label={`Copiar nome de ${nomeExibido}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border/60 bg-background/70 hover:bg-accent hover:border-primary/40 text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
            >
              <Copy className="h-3 w-3" />
            </button>
            <Badge variant="outline" className={cn("text-[11px] px-2.5 py-0.5 tracking-wide", stBadge.color)}>
              {stBadge.label}
            </Badge>
            {isMulti && (
              <Badge variant="outline" className="text-[11px] px-2 py-0.5 border-purple-500/40 bg-purple-500/15 text-purple-300 font-semibold">
                {totalContas} Contas
              </Badge>
            )}
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-border/70 text-muted-foreground">
              {isCurrentTab ? `${destino.label} (aba atual)` : destino.label}
            </Badge>
          </div>

          {/* Linha 2 (quando conta única): Resumo compacto padrão */}
          {!isMulti && (
            <div className="flex items-center flex-wrap gap-1.5">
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
                  value={primaryValidade.dataFormatada}
                  copyValue={primaryValidade.dataFormatada}
                  icon={<Calendar className="h-3 w-3 text-muted-foreground shrink-0" />}
                  className="tabular-nums"
                />
              )}
              {primaryValidade.dias !== null && (
                <CopyChip
                  label="Validade"
                  value={primaryValidade.validadeLabel}
                  copyValue={primaryValidade.validadeLabel}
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
          )}
        </div>

        {/* Barra de ações rápidas (botões de ação isolam clique para não acionar navegação acidental) */}
        <div className="flex items-center flex-wrap justify-end gap-1.5 shrink-0 pt-1.5 lg:pt-0 border-t border-border/40 lg:border-t-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            title={hasColetivo ? "Copiar comprovante individual" : "Copiar comprovante"}
            onClick={(e) => {
              e.stopPropagation();
              void copiarComprovanteCliente(c, allClientes, true);
            }}
            className="h-7 px-2.5 text-xs gap-1"
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            <span>Comprovante</span>
          </Button>

          {hasColetivo && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              title={`Copiar comprovante coletivo (${contasAtivasVinculadas.length} contas ativas)`}
              onClick={(e) => {
                e.stopPropagation();
                void copiarComprovanteCliente(c, allClientes, false);
              }}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
              <span>Coletivo ({contasAtivasVinculadas.length})</span>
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

          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Ir para o cadastro do cliente"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(c, destino);
            }}
            className="h-7 px-2.5 text-xs gap-1 font-semibold"
          >
            <span>{actionText}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Quando há 2ª, 3ª, 4ª+ conta cadastrada, exibe todas em ordem de vencimento (menor -> maior) */}
      {isMulti && (
        <div className="rounded-lg border border-border/60 bg-background/45 divide-y divide-border/50">
          {sortedContas.map(({ cliente: conta, destino: contaDest }, idx) => {
            const valConta = getValidadeMeta(conta.data_vencimento);
            const badgeConta = getClienteStatusBadge(conta, valConta.dias);
            const normContaNome = normalizeSearchText(conta.nome).trim();
            const showContaNome = normContaNome && normContaNome !== normHeaderNome;

            return (
              <div
                key={conta.id ?? `${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate(conta, resolveClickDestino(contaDest));
                }}
                title="Clique para abrir diretamente esta conta e ver todas as contas vinculadas"
                className="px-2.5 py-1.5 flex items-center flex-wrap gap-1.5 hover:bg-sky-500/12 transition-colors cursor-pointer"
              >
                <span className="text-[10px] font-bold text-muted-foreground tabular-nums shrink-0 min-w-[24px]">
                  {idx + 1}ª
                </span>
                {showContaNome && (
                  <span className="text-xs font-semibold text-foreground truncate max-w-[180px]">
                    {conta.nome}
                  </span>
                )}
                <Badge variant="outline" className={cn("text-[10px] px-2 py-0 tracking-wide", badgeConta.color)}>
                  {badgeConta.label}
                </Badge>
                {conta.servidor?.nome && (
                  <CopyChip
                    label="Servidor"
                    value={conta.servidor.nome}
                    icon={<Server className="h-3 w-3 text-muted-foreground shrink-0" />}
                  />
                )}
                {conta.aplicativo && (
                  <CopyChip
                    label="App"
                    value={conta.aplicativo}
                    icon={<Tv className="h-3 w-3 text-muted-foreground shrink-0" />}
                  />
                )}
                {conta.data_vencimento && (
                  <CopyChip
                    label="Vencimento"
                    value={valConta.dataFormatada}
                    copyValue={valConta.dataFormatada}
                    icon={<Calendar className="h-3 w-3 text-muted-foreground shrink-0" />}
                    className="tabular-nums"
                  />
                )}
                {valConta.dias !== null && (
                  <CopyChip
                    label="Validade"
                    value={valConta.validadeLabel}
                    copyValue={valConta.validadeLabel}
                    icon={<Clock className="h-3 w-3 text-muted-foreground shrink-0" />}
                    className="tabular-nums"
                  />
                )}
                {conta.deleted_at && (
                  <CopyChip
                    label="Excluído em"
                    value={formatDateTimeBR(conta.deleted_at)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
