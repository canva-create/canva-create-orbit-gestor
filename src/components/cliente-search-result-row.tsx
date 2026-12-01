import { useEffect, useState, type RefObject } from "react";
import {
  ArrowRight,
  Check,
  ClipboardCopy,
  Copy,
  Eye,
  KeyRound,
  MessageCircle,
  Phone,
  Server,
  Tv,
  User,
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
  diasParaVencer,
  formatDateBR,
  isClienteAtivo,
  isClienteVencido,
  maskPhoneBR,
  statusMeta,
  whatsappLink,
  type ClienteDestino,
} from "@/lib/iptv";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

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
  const [copied, setCopied] = useState(false);

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    const ok = await copiarCampoCliente(copyValue ?? value, label);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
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

type ClienteSearchResultRowProps = {
  cliente: any;
  destino: ClienteDestino;
  allClientes: any[];
  isCurrentTab?: boolean;
  isHighlighted?: boolean;
  navigateLabel?: string;
  onNavigate: () => void;
  onOpenDetails?: () => void;
};

export function ClienteSearchResultRow({
  cliente: c,
  destino,
  allClientes,
  isCurrentTab = false,
  isHighlighted = false,
  navigateLabel,
  onNavigate,
  onOpenDetails,
}: ClienteSearchResultRowProps) {
  const dias = diasParaVencer(c.data_vencimento);
  const creds = getClientCredentials(c);
  const contasVinculadas = encontrarContasVinculadas(c, allClientes, true);
  const isMulti = contasVinculadas.length > 1;
  const phoneFormatted = c.telefone ? maskPhoneBR(c.telefone) : "";

  const stBadge = c.deleted_at
    ? { label: "EXCLUÍDO", color: "bg-orange-500/20 text-orange-400 border-orange-500/40" }
    : isClienteVencido(c)
    ? { label: "VENCIDO", color: "bg-red-500/20 text-red-400 border-red-500/40" }
    : isClienteAtivo(c)
    ? { label: "ATIVO", color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" }
    : statusMeta(c.status);

  const actionText = navigateLabel ?? (isCurrentTab ? "Localizar" : "Ir para aba");

  return (
    <div
      className={cn(
        "p-3 sm:px-4 sm:py-3 hover:bg-accent/50 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-2.5",
        isHighlighted && "bg-accent/80 ring-1 ring-inset ring-primary/40"
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        {/* Linha 1: Nome copiável + badges de status/localização + botão rápido de copiar nome */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onNavigate}
            className="font-bold text-sm sm:text-base text-foreground hover:text-primary transition-colors text-left cursor-pointer"
            title="Clique para abrir o cliente na aba correspondente"
          >
            {c.nome}
          </button>
          <button
            type="button"
            onClick={() => copiarCampoCliente(c.nome, "Nome")}
            title="Copiar nome do cliente"
            aria-label={`Copiar nome de ${c.nome}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border/60 bg-background/70 hover:bg-accent hover:border-primary/40 text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          >
            <Copy className="h-3 w-3" />
          </button>
          <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0 font-medium", stBadge.color)}>
            {stBadge.label}
          </Badge>
          {isMulti && (
            <Badge className="text-[10px] px-1.5 py-0 bg-purple-500/15 border border-purple-500/30 text-purple-400 font-semibold">
              {contasVinculadas.length} Contas
            </Badge>
          )}
          <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", destino.badgeClass)}>
            {isCurrentTab ? `${destino.label} (aba atual)` : destino.label}
          </Badge>
          <Badge
            variant="outline"
            className={cn(
              "text-[10px] px-1.5 py-0",
              c.status_pagamento === "pago"
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : "bg-red-500/15 text-red-400 border-red-500/30"
            )}
          >
            {c.status_pagamento === "pago" ? "PAGO" : "DEVENDO"}
          </Badge>
        </div>

        {/* Linha 2: Chips copiáveis com todos os dados disponíveis do cliente */}
        <div className="flex items-center flex-wrap gap-1.5">
          {phoneFormatted && (
            <CopyChip
              label="Tel"
              value={phoneFormatted}
              copyValue={String(c.telefone)}
              icon={<Phone className="h-3 w-3 text-emerald-400 shrink-0" />}
              className="text-emerald-400"
            />
          )}
          {c.servidor?.nome && (
            <CopyChip
              label="Servidor"
              value={c.servidor.nome}
              icon={<Server className="h-3 w-3 text-slate-300 shrink-0" />}
            />
          )}
          {c.aplicativo && (
            <CopyChip
              label="App"
              value={c.aplicativo}
              icon={<Tv className="h-3 w-3 text-cyan-400 shrink-0" />}
              className="text-cyan-400"
            />
          )}
          {c.data_vencimento && (
            <CopyChip
              label="Venc"
              value={`${formatDateBR(c.data_vencimento)}${dias !== null ? ` (${dias >= 0 ? `+${dias}` : dias}d)` : ""}`}
              copyValue={formatDateBR(c.data_vencimento)}
              className={dias !== null && dias < 0 ? "text-red-400" : dias === 0 ? "text-amber-400" : ""}
            />
          )}
          {creds.mac && (
            <CopyChip
              label="MAC"
              value={creds.mac}
              className="font-mono text-[11px]"
            />
          )}
          {creds.device && (
            <CopyChip
              label="Device"
              value={creds.device}
              className="font-mono text-[11px]"
            />
          )}
          {creds.usuario && (
            <CopyChip
              label="Usuário"
              value={creds.usuario}
              className="font-mono text-[11px]"
            />
          )}
          {creds.senha && (
            <CopyChip
              label="Senha"
              value={creds.senha}
              className="font-mono text-[11px]"
            />
          )}
          {c.observacao && (
            <CopyChip
              label="Obs"
              value={c.observacao}
              className="max-w-[260px] sm:max-w-sm"
            />
          )}
        </div>
      </div>

      {/* Barra de ações rápidas */}
      <div className="flex items-center flex-wrap justify-end gap-1.5 shrink-0 pt-2 lg:pt-0 border-t border-border/40 lg:border-t-0">
        <Button
          type="button"
          size="sm"
          variant="outline"
          title={isMulti ? "Copiar comprovante individual" : "Copiar comprovante"}
          onClick={() => copiarComprovanteCliente(c, allClientes, true)}
          className="h-8 px-2.5 text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/15 gap-1"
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
            onClick={() => copiarComprovanteCliente(c, allClientes, false)}
            className="h-8 px-2.5 text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-500/15 gap-1"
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
            onClick={() => copiarCampoCliente(montarTextoCredenciais(c), "Credenciais")}
            className="h-8 px-2.5 text-xs gap-1"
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
            onClick={() => window.open(whatsappLink(c.telefone), "_blank")}
            className="h-8 px-2.5 text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/15 gap-1"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">WhatsApp</span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          title="Copiar nome do cliente"
          onClick={() => copiarCampoCliente(c.nome, "Nome")}
          className="h-8 px-2.5 text-xs gap-1 hidden sm:inline-flex"
        >
          <User className="h-3.5 w-3.5" />
          <span>Nome</span>
        </Button>

        {onOpenDetails && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Ver detalhes completos"
            onClick={onOpenDetails}
            className="h-8 px-2.5 text-xs text-blue-400 hover:text-blue-300 hover:bg-blue-500/15 gap-1"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Ficha</span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="default"
          title="Ir para o cadastro do cliente"
          onClick={onNavigate}
          className="h-8 px-3 text-xs gap-1 font-semibold"
        >
          <span>{actionText}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
