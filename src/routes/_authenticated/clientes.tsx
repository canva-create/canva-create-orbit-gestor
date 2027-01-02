import { ServidorCombobox, ServidorSelectItems, ServidorDropdownItems, ServidorSiteButton } from "@/lib/servidores-ui";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { custoCliente, creditosPorDias, registrarMovimentacaoCredito } from "@/lib/creditos";
import { atribuirCodigosEmLote } from "@/lib/codigo-cliente";
import { z } from "zod";
import { useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchClientes, fetchServidores, fetchHistorico } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Plus, Search, Pencil, Trash2, Copy, RefreshCw, CalendarPlus, MessageCircle, FileText, Eye, Download, Upload, Users, ClipboardCopy, FileDown, DollarSign as DollarIcon, Trash, Send, MoreVertical, Smartphone, Phone, User, Columns3, Undo2, ExternalLink, Globe } from "lucide-react";
import { fetchAplicativosCatalogo, fetchAplicativosSites, findAppSiteUrl } from "@/lib/aplicativos";
import { useMemo, useRef, useState } from "react";
import {
  addDaysISO,
  compareComSelecionadoPrimeiro,
  currencyBRL,
  diasParaVencer,
  encontrarTodasContasCliente,
  formatDateBR,
  formatDateTimeBR,
  isClienteAtivo,
  maskPhoneBR,
  matchesClienteSearch,
  statusMeta,
  toISODate,
  whatsappLink,
} from "@/lib/iptv";
import { ClienteDialog } from "@/components/cliente-dialog";
import { AcrescentarDiasDialog } from "@/components/acrescentar-dias-dialog";
import { reverterUltimaRenovacao } from "@/lib/reverter-renovacao";
import { FichaClienteDialog } from "@/components/ficha-cliente-dialog";
import { UniversalClienteSearchInput } from "@/components/universal-cliente-search-input";
import { ValidadeDiasPill, VencimentoCopyPill } from "@/components/cliente-search-result-row";
import { cn } from "@/lib/utils";
import {
  copyComprovanteVencimentoImageToClipboard,
  exportComprovanteVencimentoPNG,
  comprovanteVencimentoTextoFormatado,
  encontrarContasVinculadas,
  comprovanteVencimentoMultiContasTextoFormatado,
  extrairNomeBaseCliente,
  getClientCredentials,
  montarTextoCredenciais,
} from "@/lib/comprovante-vencimento-generator";
import { ImportReviewDialog } from "@/components/import-review-dialog";
import { GerarCodigosButton } from "@/components/gerar-codigos-button";
import { normalizeImportRows, type NormalizedRow, type ColumnMapping } from "@/lib/import-clientes.functions";
import { toast } from "sonner";
import { StatCard } from "@/components/stat-card";
import { AlertTriangle, Clock, CalendarClock, DollarSign, TrendingUp, CheckCircle2, CalendarDays } from "lucide-react";
import * as XLSX from "xlsx";
import { PaginationControls, INITIAL_LOAD, LOAD_STEP, PAGE_SIZES, type PageSize } from "@/components/pagination-controls";
import { DensityToggle, densityClass, type Density } from "@/components/density-toggle";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { confirmDialog } from "@/lib/confirm";
import { AtivacaoClienteDialog } from "@/components/ativacao-cliente-dialog";
import { logAudit } from "@/lib/audit";

const DIAS_RAPIDOS = [1, 2, 30, 31, 90, 180, 365];

const COLUNAS_TABELA = [
  "Código",
  "Celular",
  "Servidor",
  "Início",
  "Vencimento",
  "Status",
  "Dias",
  "Pgto",
  "Custo",
  "Valor",
  "Lucro",
  "MAC / Login",
  "Device / Senha",
  "App",
  "Observações",
] as const;

type ColunaTabela = (typeof COLUNAS_TABELA)[number];
const COLUNAS_STORAGE_KEY = "clientes:colunas-visiveis";

const COLUNAS_PADRAO = [
  "Cliente",
  "Código",
  "Telefone",
  "Servidor",
  "Data Início",
  "Vencimento",
  "Status",
  "Pagamento",
  "Custo",
  "Valor Pago",
  "Lucro",
  "MAC / Login",
  "Device / Senha",
  "Aplicativo",
  "Observação",
];

const COLUNAS_EXPORT = [
  ...COLUNAS_PADRAO,
  "Categoria Servidor",
  "Dias p/ Vencer",
  "Situação",
  "Lembrete no dia",
  "Lembrete 1 dia antes",
  "Lembrete vencimento",
  "Lembrete após",
  "Cadastrado em",
  "Atualizado em",
  "ID",
];

export const Route = createFileRoute("/_authenticated/clientes")({
  head: () => ({
    meta: [
      { title: "Clientes Ativos — Rodolfo TV" },
      { property: "og:title", content: "Clientes Ativos — Rodolfo TV" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search?.q === "string" ? search.q : "",
    clienteId: typeof search?.clienteId === "string" ? search.clienteId : "",
    filtro: typeof search?.filtro === "string" ? search.filtro : "todos",
  }),
  errorComponent: ({ error }) => {
    return (
      <div className="p-6 space-y-4">
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-destructive space-y-2">
          <h2 className="text-lg font-bold">Erro ao carregar Clientes</h2>
          <p className="text-sm">{error?.message || "Ocorreu um erro inesperado."}</p>
          <Button variant="outline" size="sm" onClick={() => window.location.href = "/clientes"}>
            Recarregar página
          </Button>
        </div>
      </div>
    );
  },
  component: ClientesPage,
});

function ClientesPage() {
  const qc = useQueryClient();
  const searchParams = Route.useSearch();
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const { data: servidores = [] } = useQuery({ queryKey: ["servidores"], queryFn: fetchServidores });
  const { data: historico = [] } = useQuery({ queryKey: ["historico"], queryFn: () => fetchHistorico() });
  const { data: catalogoApps = [] } = useQuery({ queryKey: ["aplicativos_catalogo"], queryFn: fetchAplicativosCatalogo });
  const { data: sitesApps = [] } = useQuery({ queryKey: ["aplicativos_sites"], queryFn: fetchAplicativosSites });
  const servidoresMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of servidores as any[]) {
      if (s?.id) map.set(s.id, s);
    }
    return map;
  }, [servidores]);
  const [q, setQ] = useState(searchParams.q ?? "");
  useEffect(() => {
    setQ(searchParams.q ?? "");
  }, [searchParams.q]);
  const [filtro, setFiltro] = useState(searchParams.filtro ?? "todos");
  useEffect(() => {
    if (searchParams.filtro) setFiltro(searchParams.filtro);
  }, [searchParams.filtro]);
  const [servidorFiltro, setServidorFiltro] = useState("todos");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [renovOpen, setRenovOpen] = useState(false);
  const [renovCliente, setRenovCliente] = useState<any | null>(null);
  const [ativOpen, setAtivOpen] = useState(false);
  const [ativCliente, setAtivCliente] = useState<any | null>(null);
  const [fichaOpen, setFichaOpen] = useState(false);
  const [fichaCliente, setFichaCliente] = useState<any | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const updateFileRef = useRef<HTMLInputElement>(null);
  const [updateProgress, setUpdateProgress] = useState<{ total: number; done: number; updated: number; skipped: number; notFound: number } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importRows, setImportRows] = useState<NormalizedRow[]>([]);
  const [importMapping, setImportMapping] = useState<ColumnMapping[]>([]);
  const [importUnmapped, setImportUnmapped] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ total: number; done: number; ok: number; fail: number } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loadedCount, setLoadedCount] = useState<number>(INITIAL_LOAD);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [page, setPage] = useState<number>(1);
  const [density, setDensity] = useState<Density>("compact");
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLUNAS_STORAGE_KEY);
      if (raw) setHiddenCols(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);
  const showCol = (c: ColunaTabela) => {
    if (c === "MAC / Login") return !hiddenCols["MAC / Login"] && !hiddenCols["MAC"];
    if (c === "Device / Senha") return !hiddenCols["Device / Senha"] && !hiddenCols["Device"];
    return !hiddenCols[c];
  };
  function toggleCol(c: ColunaTabela) {
    setHiddenCols((prev) => {
      const next = { ...prev, [c]: !prev[c] };
      if (!next[c]) delete next[c];
      try { localStorage.setItem(COLUNAS_STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }
  const colunasVisiveis = COLUNAS_TABELA.filter(showCol).length;
  const [deleteAllProgress, setDeleteAllProgress] = useState<{ total: number; done: number; display: number } | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const openedFromSearchRef = useRef<string | null>(null);

  const grupoClienteInfo = useMemo(() => {
    if (!highlightedId) return null;
    const alvo = (clientes as any[]).find((c) => c.id === highlightedId);
    if (!alvo) return null;
    const contas = encontrarTodasContasCliente(alvo, clientes as any[]);
    const nomeBase = extrairNomeBaseCliente(String(alvo.nome ?? "")).base || alvo.nome || "";
    return {
      alvo,
      nomeBase,
      contas,
      ids: new Set(contas.map((c: any) => c.id)),
    };
  }, [clientes, highlightedId]);

  useEffect(() => {
    if (!searchParams.clienteId) {
      openedFromSearchRef.current = null;
      return;
    }
    if (openedFromSearchRef.current === searchParams.clienteId) return;
    const cliente = (clientes as any[]).find((c) => c.id === searchParams.clienteId);
    if (!cliente) return;
    openedFromSearchRef.current = searchParams.clienteId;
    const contas = encontrarTodasContasCliente(cliente, clientes as any[]);
    const hasMixed = contas.some((a: any) => !isClienteAtivo(a));
    const baseQuery = extrairNomeBaseCliente(String(cliente.nome ?? "")).base || cliente.nome || searchParams.q || "";
    setQ(baseQuery);
    const targetFiltro =
      searchParams.filtro && searchParams.filtro !== "todos"
        ? searchParams.filtro
        : hasMixed
        ? "todos_cadastros"
        : cliente.status === "cancelado"
        ? "cancelado"
        : cliente.status === "suspenso"
        ? "suspenso"
        : isClienteAtivo(cliente)
        ? "todos"
        : "todos_cadastros";
    setFiltro(targetFiltro);
    setServidorFiltro("todos");
    setHighlightedId(cliente.id);
    setLoadedCount((prev) => Math.max(prev, contas.length));
    setPage(1);
  }, [clientes, searchParams.clienteId, searchParams.q, searchParams.filtro]);

  const clientesAtivos = useMemo(
    () => (clientes as any[]).filter(isClienteAtivo),
    [clientes]
  );

  const filtered = useMemo(() => {
    const baseSource =
      filtro === "cancelado" || filtro === "suspenso" || filtro === "todos_cadastros"
        ? (clientes as any[])
        : clientesAtivos;

    return baseSource.filter((c: any) => {
      const dias = diasParaVencer(c.data_vencimento);
      const matchQ = grupoClienteInfo ? grupoClienteInfo.ids.has(c.id) : matchesClienteSearch(c, q);
      const matchServ = servidorFiltro === "todos" || c.servidor_id === servidorFiltro;
      let matchF = true;
      if (filtro === "ativos") matchF = (dias === null || dias > 0) && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "hoje") matchF = dias === 0 && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "amanha") matchF = dias === 1 && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "em2dias") matchF = dias === 2 && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "pagos") matchF = c.status_pagamento === "pago" && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "devendo") matchF = c.status_pagamento === "devendo" && c.status !== "cancelado" && c.status !== "suspenso";
      else if (filtro === "cancelado") matchF = c.status === "cancelado";
      else if (filtro === "suspenso") matchF = c.status === "suspenso";
      else if (filtro === "todos_cadastros") matchF = true;
      else if (filtro === "todos") {
        matchF = (dias === null || dias >= 0) && c.status !== "cancelado" && c.status !== "suspenso";
      }
      return matchQ && matchServ && matchF;
    }).sort((a: any, b: any) => compareComSelecionadoPrimeiro(a, b, highlightedId, q));
  }, [clientes, clientesAtivos, q, filtro, servidorFiltro, grupoClienteInfo, highlightedId]);

  const totalFiltered = filtered.length;
  const loaded = Math.min(loadedCount, totalFiltered);
  const effectivePageSize: PageSize = grupoClienteInfo
    ? (PAGE_SIZES.find((s) => s >= totalFiltered && s >= pageSize) ?? 100)
    : pageSize;
  const totalPages = Math.max(1, Math.ceil(loaded / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * effectivePageSize;
  const pageItems = useMemo(
    () => filtered.slice(0, loaded).slice(pageStart, pageStart + effectivePageSize),
    [filtered, loaded, pageStart, effectivePageSize],
  );

  const stats = useMemo(() => {
    const total = clientesAtivos.length;
    const vencidos1 = (clientes as any[]).filter((c: any) => !c.deleted_at && diasParaVencer(c.data_vencimento) === -1).length;
    const vencidos2 = (clientes as any[]).filter((c: any) => !c.deleted_at && diasParaVencer(c.data_vencimento) === -2).length;
    const hoje = clientesAtivos.filter((c: any) => diasParaVencer(c.data_vencimento) === 0).length;
    const amanha = clientesAtivos.filter((c: any) => diasParaVencer(c.data_vencimento) === 1).length;
    const em2dias = clientesAtivos.filter((c: any) => diasParaVencer(c.data_vencimento) === 2).length;
    const pendentes = clientesAtivos.filter((c: any) => c.status_pagamento === "devendo").length;
    const pagos = clientesAtivos.filter((c: any) => c.status_pagamento === "pago").length;
    const cancelados = (clientes as any[]).filter((c: any) => c.status === "cancelado").length;
    const suspensos = (clientes as any[]).filter((c: any) => c.status === "suspenso").length;
    const receita = clientesAtivos.reduce((s: number, c: any) => s + Number(c.valor_pago || 0), 0);
    const custo = clientesAtivos.reduce((s: number, c: any) => s + custoCliente(c, historico), 0);
    return { total, vencidos1, vencidos2, hoje, amanha, em2dias, pendentes, pagos, cancelados, suspensos, receita, lucro: receita - custo };
  }, [clientes, clientesAtivos, historico]);

  function newCliente() { setEditing(null); setOpen(true); }
  function editCliente(c: any) { setEditing(c); setOpen(true); }

  async function remove(id: string) {
    const target = clientes.find((c: any) => c.id === id);
    const nome = target?.nome ?? "este cliente";
    const ok = await confirmDialog({
      title: "Mover para a lixeira?",
      description: `O cliente "${nome}" poderá ser restaurado em Backup › Excluídos.`,
      confirmText: "Mover para lixeira",
      destructive: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("clientes").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.error(error.message);
    await logAudit({
      categoria: "cliente",
      acao: "excluir",
      descricao: `Cliente "${target?.nome ?? "-"}" movido para a lixeira`,
      entidade: "clientes",
      entidade_id: id,
      entidade_nome: target?.nome ?? null,
      dados_anteriores: target ?? null,
    });
    toast.success("Cliente movido para a lixeira");
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  async function excluirTodosClientes() {
    const ok = await confirmDialog({
      title: "Mover TODOS os clientes para a lixeira?",
      description: "Todos os clientes serão movidos para Backup › Excluídos e poderão ser restaurados.\nOs SERVIDORES NÃO serão afetados.",
      confirmText: "Mover todos",
      destructive: true,
    });
    if (!ok) return;
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return toast.error("Sessão expirada");

    // Buscar todos os IDs de clientes do usuário
    const { data: ids, error: idsErr } = await supabase
      .from("clientes")
      .select("id")
      .eq("user_id", user.id)
      .is("deleted_at", null);
    if (idsErr) return toast.error(idsErr.message);
    const allIds = (ids ?? []).map((r: any) => r.id as string);
    const total = allIds.length;
    if (total === 0) {
      toast.info("Nenhum cliente para excluir.");
      return;
    }

    const BATCH = 20;
    let done = 0;
    let failures = 0;
    setDeleteAllProgress({ total, done: 0, display: 0 });
    await new Promise((r) => setTimeout(r, 0));

    for (let i = 0; i < allIds.length; i += BATCH) {
      const chunk = allIds.slice(i, i + BATCH);
      const { error } = await supabase.from("clientes").update({ deleted_at: new Date().toISOString() }).in("id", chunk);
      if (error) {
        failures += chunk.length;
        console.error("Erro ao excluir lote:", error);
      } else {
        done += chunk.length;
      }
      const rawPct = Math.floor(((i + chunk.length) / total) * 100);
      const display = Math.min(100, Math.floor(rawPct / 5) * 5);
      setDeleteAllProgress({ total, done: i + chunk.length, display });
      await new Promise((r) => setTimeout(r, 0));
    }

    setDeleteAllProgress({ total, done: total, display: 100 });
    await new Promise((r) => setTimeout(r, 300));
    setDeleteAllProgress(null);

    if (failures > 0) {
      toast.error(`${done} excluído(s), ${failures} falharam.`);
    } else {
      toast.success(`${done} cliente(s) movido(s) para a lixeira. Servidores preservados.`);
    }
    await logAudit({ categoria: "cliente", acao: "excluir", descricao: `Exclusão em massa: ${done} cliente(s) movido(s) para a lixeira`, entidade: "clientes", metadata: { total, done, failures } });
    qc.invalidateQueries();
  }

  function toggleSelectionMode() {
    setSelectionMode((v) => {
      if (v) setSelected(new Set());
      return !v;
    });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setSelected((prev) => {
      const visibleIds = filtered.map((c: any) => c.id as string);
      const allSelected = visibleIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  async function excluirSelecionados() {
    if (selected.size === 0) return toast.error("Nenhum cliente selecionado");
    const ok = await confirmDialog({
      title: `Mover ${selected.size} cliente(s) para a lixeira?`,
      description: "Você poderá restaurá-los em Backup › Excluídos.",
      confirmText: "Mover para lixeira",
      destructive: true,
    });
    if (!ok) return;
    const ids = Array.from(selected);
    const { error } = await supabase.from("clientes").update({ deleted_at: new Date().toISOString() }).in("id", ids);
    if (error) return toast.error(error.message);
    await logAudit({ categoria: "cliente", acao: "excluir", descricao: `${ids.length} cliente(s) selecionado(s) movido(s) para a lixeira`, entidade: "clientes", metadata: { ids } });
    toast.success(`${ids.length} cliente(s) movido(s) para a lixeira`);
    setSelected(new Set());
    setSelectionMode(false);
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  async function changeServidor(clienteId: string, servidorId: string | null) {
    const { error } = await supabase.from("clientes").update({ servidor_id: servidorId }).eq("id", clienteId);
    if (error) return toast.error(error.message);
    await logAudit({ categoria: "cliente", acao: "transferir", descricao: "Servidor do cliente alterado", entidade: "clientes", entidade_id: clienteId, dados_novos: { servidor_id: servidorId } });
    toast.success("Servidor atualizado!");
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  async function duplicate(c: any) {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    const { id, created_at, updated_at, servidor, ...rest } = c;
    const { error } = await supabase.from("clientes").insert({ ...rest, user_id: user.id, nome: `${c.nome} (cópia)` });
    if (error) return toast.error(error.message);
    await logAudit({ categoria: "cliente", acao: "duplicar", descricao: `Cliente "${c.nome}" duplicado`, entidade: "clientes", entidade_id: c.id, entidade_nome: c.nome });
    toast.success("Duplicado!");
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  async function addDias(c: any, dias: number) {
    const diasRestantes = diasParaVencer(c.data_vencimento) ?? 0;
    const baseVenc = c.data_vencimento && diasRestantes >= 0 ? c.data_vencimento : toISODate(new Date());
    const novo = addDaysISO(baseVenc, dias);
    const custo = custoCliente(c, historico);
    const creditos = creditosPorDias(dias);

    const ok = await confirmDialog({
      title: `Confirmar acréscimo de ${dias} dias`,
      description: `Cliente: ${c.nome}\nVencimento: ${formatDateBR(c.data_vencimento)} → ${formatDateBR(novo)}\nCréditos a descontar: ${creditos}\nCusto: ${currencyBRL(custo)}\n\nConfirma o acréscimo de dias?`,
      confirmText: "Confirmar acréscimo",
    });
    if (!ok) return;

    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    const { error } = await supabase.from("clientes").update({ data_vencimento: novo }).eq("id", c.id);
    if (error) return toast.error(error.message);
    await supabase.from("historico_renovacoes").insert({
      user_id: user.id,
      cliente_id: c.id,
      dias_adicionados: dias,
      valor_recebido: 0,
      custo,
      lucro: -custo,
      vencimento_anterior: c.data_vencimento,
      vencimento_novo: novo,
    });
    let erroCreditoMsg: string | null = null;
    if (c.servidor_id && creditos > 0) {
      try {
        await registrarMovimentacaoCredito({
          servidor_id: c.servidor_id,
          quantidade: -creditos,
          tipo: "renovacao",
          motivo: `Acréscimo ${dias}d — ${c.nome}`,
          cliente_id: c.id,
        });
      } catch (e: any) {
        erroCreditoMsg = e?.message || "Erro ao debitar crédito";
      }
    }
    if (erroCreditoMsg) {
      toast.warning(`+${dias} dias adicionados, mas falha ao descontar crédito: ${erroCreditoMsg}`);
    } else {
      toast.success(`+${dias} dias`);
    }
    qc.invalidateQueries({ queryKey: ["clientes"] });
    qc.invalidateQueries({ queryKey: ["historico"] });
    qc.invalidateQueries({ queryKey: ["creditos_saldos"] });
    qc.invalidateQueries({ queryKey: ["creditos_movs"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores-count"] });
  }

  async function renovar(c: any) {
    const diasStr = prompt("Quantos dias renovar?", "30");
    if (!diasStr) return;
    const dias = Number(diasStr);
    if (!dias || dias <= 0) return toast.error("Informe uma quantidade válida de dias");
    const valorStr = prompt("Valor cobrado/recebido (R$)?", String(c.valor_pago || 30));
    if (valorStr === null) return;
    const valor = Number(valorStr);
    const diasRestantes = diasParaVencer(c.data_vencimento) ?? 0;
    const baseVenc = c.data_vencimento && diasRestantes >= 0 ? c.data_vencimento : toISODate(new Date());
    const novo = addDaysISO(baseVenc, dias);
    const custo = custoCliente(c, historico);
    const creditos = creditosPorDias(dias);

    const ok = await confirmDialog({
      title: "Confirmar valor da renovação",
      description: `Cliente: ${c.nome}\nDias adicionados: +${dias} dias\nVencimento: ${formatDateBR(c.data_vencimento)} → ${formatDateBR(novo)}\nValor cobrado/recebido: ${currencyBRL(valor)}\nCusto: ${currencyBRL(custo)}\nLucro: ${currencyBRL(valor - custo)}\nCréditos a debitar: ${creditos}\n\nConfirma o valor e a autorização desta renovação?`,
      confirmText: "Autorizar renovação",
    });
    if (!ok) return;

    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    const { error } = await supabase.from("clientes").update({
      data_vencimento: novo,
      valor_pago: valor,
      status_pagamento: "pago",
      status: "ativo",
    }).eq("id", c.id);
    if (error) return toast.error(error.message);
    await supabase.from("historico_renovacoes").insert({
      user_id: user.id,
      cliente_id: c.id,
      dias_adicionados: dias,
      valor_recebido: valor,
      custo: custo,
      lucro: valor - custo,
      vencimento_anterior: c.data_vencimento,
      vencimento_novo: novo,
      status_pagamento: "pago"
    });

    let erroCreditoMsg: string | null = null;
    if (c.servidor_id && creditos > 0) {
      try {
        await registrarMovimentacaoCredito({
          servidor_id: c.servidor_id,
          quantidade: -creditos,
          tipo: "renovacao",
          motivo: `Renovação ${dias}d (Pago) — ${c.nome}`,
          cliente_id: c.id,
        });
      } catch (e: any) {
        erroCreditoMsg = e?.message || "Erro ao debitar crédito";
      }
    }

    if (erroCreditoMsg) {
      toast.warning(`Renovação concluída, mas falha ao descontar crédito: ${erroCreditoMsg}`);
    } else {
      toast.success("Renovação concluída!");
    }
    await logAudit({ categoria: "renovacao", acao: "renovar", descricao: `Renovação rápida de "${c.nome}" (+${dias} dias / ${currencyBRL(valor)})`, entidade: "clientes", entidade_id: c.id, entidade_nome: c.nome, dados_anteriores: { data_vencimento: c.data_vencimento }, dados_novos: { data_vencimento: novo, valor_recebido: valor } });
    qc.invalidateQueries({ queryKey: ["clientes"] });
    qc.invalidateQueries({ queryKey: ["historico"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores-count"] });
    qc.invalidateQueries({ queryKey: ["creditos_saldos"] });
    qc.invalidateQueries({ queryKey: ["faturamento_bruto_dia"] });
    qc.invalidateQueries();
  }

  async function renovarDevendo(c: any) {
    const diasStr = prompt("Quantos dias renovar?", "30");
    if (!diasStr) return;
    const dias = Number(diasStr);
    if (!dias || dias <= 0) return toast.error("Informe uma quantidade válida de dias");
    const valorPendente = Number(c.valor_pago || 0);
    const diasRestantes = diasParaVencer(c.data_vencimento) ?? 0;
    const baseVenc = c.data_vencimento && diasRestantes >= 0 ? c.data_vencimento : toISODate(new Date());
    const novo = addDaysISO(baseVenc, dias);
    const custo = custoCliente(c, historico);
    const creditos = creditosPorDias(dias);

    const ok = await confirmDialog({
      title: "Confirmar renovação DEVENDO",
      description: `Cliente: ${c.nome}\nDias adicionados: +${dias} dias\nVencimento: ${formatDateBR(c.data_vencimento)} → ${formatDateBR(novo)}\nValor pendente: ${currencyBRL(valorPendente)}\nCusto imediato: ${currencyBRL(custo)}\nCréditos a debitar: ${creditos}\n\nConfirma a autorização desta renovação pendente?`,
      confirmText: "Autorizar renovação",
    });
    if (!ok) return;

    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;

    const { error } = await supabase.from("clientes").update({
      data_vencimento: novo,
      status_pagamento: "devendo",
      status: "ativo",
    }).eq("id", c.id);
    if (error) return toast.error(error.message);

    await supabase.from("historico_renovacoes").insert({
      user_id: user.id,
      cliente_id: c.id,
      dias_adicionados: dias,
      valor_recebido: 0,
      valor_pendente: valorPendente,
      custo: custo,
      lucro: -custo,
      vencimento_anterior: c.data_vencimento,
      vencimento_novo: novo,
      status_pagamento: "devendo"
    });

    // Debita o crédito do servidor no mesmo instante
    let erroCreditoMsg: string | null = null;
    if (c.servidor_id && creditos > 0) {
      try {
        await registrarMovimentacaoCredito({
          servidor_id: c.servidor_id,
          quantidade: -creditos,
          tipo: "renovacao",
          motivo: `Renovação ${dias}d (Devendo) — ${c.nome}`,
          cliente_id: c.id,
        });
      } catch (e: any) {
        erroCreditoMsg = e?.message || "Erro ao debitar crédito";
      }
    }

    if (erroCreditoMsg) {
      toast.warning(`+${dias} dias adicionados como devendo, mas falha ao descontar crédito: ${erroCreditoMsg}`);
    } else {
      toast.success(`+${dias} dias adicionados como devendo! Crédito e custo debitados.`);
    }
    await logAudit({ categoria: "renovacao", acao: "renovar", descricao: `Renovação rápida (Devendo) de "${c.nome}" (+${dias} dias / ${currencyBRL(valorPendente)})`, entidade: "clientes", entidade_id: c.id, entidade_nome: c.nome, dados_anteriores: { data_vencimento: c.data_vencimento }, dados_novos: { data_vencimento: novo, status_pagamento: "devendo" } });
    qc.invalidateQueries({ queryKey: ["clientes"] });
    qc.invalidateQueries({ queryKey: ["historico"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores-count"] });
    qc.invalidateQueries({ queryKey: ["creditos_saldos"] });
    qc.invalidateQueries({ queryKey: ["faturamento_bruto_dia"] });
    qc.invalidateQueries();
  }

  function ficha(c: any) {
    setFichaCliente(c);
    setFichaOpen(true);
  }

  async function reverterRenovacao(c: any) {
    const ok = await reverterUltimaRenovacao(c);
    if (ok) {
      qc.invalidateQueries({ queryKey: ["clientes"] });
      qc.invalidateQueries({ queryKey: ["historico"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores-count"] });
      qc.invalidateQueries({ queryKey: ["creditos_saldos"] });
      qc.invalidateQueries({ queryKey: ["creditos_movs"] });
      qc.invalidateQueries({ queryKey: ["faturamento_bruto_dia"] });
      qc.invalidateQueries();
    }
  }

  async function copiarComprovante(c: any, forceSingle = false) {
    const contas = forceSingle ? [c] : encontrarContasVinculadas(c, clientes);
    const ids = contas.map((item) => item.id);
    const { data: ultimas } = await supabase
      .from("historico_renovacoes")
      .select("cliente_id, created_at, vencimento_novo, dias_adicionados, status")
      .in("cliente_id", ids)
      .order("created_at", { ascending: false });

    const ultimasPorConta = new Map<string, any>();
    for (const row of ultimas ?? []) {
      if ((row as any).status === "cancelada") continue;
      if (row.cliente_id && !ultimasPorConta.has(row.cliente_id)) {
        ultimasPorConta.set(row.cliente_id, row);
      }
    }
    const msg = contas.length > 1
      ? comprovanteVencimentoMultiContasTextoFormatado(contas, ultimasPorConta)
      : comprovanteVencimentoTextoFormatado(c, ultimasPorConta.get(c.id) ?? null);

    navigator.clipboard.writeText(msg);
    if (contas.length > 1) {
      toast.success(`Comprovante Unificado copiado (${contas.length} telas)!`);
    } else {
      toast.success("Comprovante copiado!");
    }
  }

  async function enviarComprovanteWhatsApp(c: any, forceSingle = false) {
    const contas = forceSingle ? [c] : encontrarContasVinculadas(c, clientes);
    const ids = contas.map((item) => item.id);
    const { data: ultimas } = await supabase
      .from("historico_renovacoes")
      .select("cliente_id, created_at, vencimento_novo, dias_adicionados, status")
      .in("cliente_id", ids)
      .order("created_at", { ascending: false });

    const ultimasPorConta = new Map<string, any>();
    for (const row of ultimas ?? []) {
      if ((row as any).status === "cancelada") continue;
      if (row.cliente_id && !ultimasPorConta.has(row.cliente_id)) {
        ultimasPorConta.set(row.cliente_id, row);
      }
    }
    const msg = contas.length > 1
      ? comprovanteVencimentoMultiContasTextoFormatado(contas, ultimasPorConta)
      : comprovanteVencimentoTextoFormatado(c, ultimasPorConta.get(c.id) ?? null);

    navigator.clipboard.writeText(msg);
    const tel = contas.find((item) => item.telefone)?.telefone || c.telefone;
    if (tel) {
      window.open(`${whatsappLink(tel)}?text=${encodeURIComponent(msg)}`, "_blank");
      toast.success(contas.length > 1 ? `Abrindo WhatsApp com comprovante unificado (${contas.length} telas)...` : "Abrindo WhatsApp com comprovante...");
    } else {
      toast.success("Comprovante copiado! (Telefone não informado)");
    }
  }

  async function handleCopiarImagemVencimento(c: any, forceSingle = false) {
    const contas = forceSingle ? [c] : encontrarContasVinculadas(c, clientes);
    const toastId = toast.loading(contas.length > 1 ? `Gerando comprovante PNG (${contas.length} telas)...` : "Gerando comprovante PNG...");
    try {
      const ok = await copyComprovanteVencimentoImageToClipboard(c, contas.length > 1 ? contas : undefined);
      if (ok) {
        toast.success(contas.length > 1 ? `Comprovante PNG Unificado copiado (${contas.length} telas)! Cole no WhatsApp.` : "Comprovante PNG copiado! Cole no WhatsApp com Ctrl + V.", { id: toastId });
      } else {
        toast.error("Seu navegador não suporta cópia direta de imagem. Use 'Gerar o PNG'.", { id: toastId });
      }
    } catch (err: any) {
      toast.error(err?.message || "Falha ao copiar imagem do comprovante", { id: toastId });
    }
  }

  async function handleGerarImagemVencimento(c: any, forceSingle = false) {
    const contas = forceSingle ? [c] : encontrarContasVinculadas(c, clientes);
    const toastId = toast.loading(contas.length > 1 ? `Gerando comprovante PNG (${contas.length} telas)...` : "Gerando comprovante PNG...");
    try {
      await exportComprovanteVencimentoPNG(c, contas.length > 1 ? contas : undefined);
      toast.success(contas.length > 1 ? `Comprovante PNG Unificado baixado (${contas.length} telas)!` : "Comprovante PNG baixado com sucesso!", { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || "Falha ao gerar comprovante PNG", { id: toastId });
    }
  }

  function enviarCredenciais(c: any) {
    const msg = montarTextoCredenciais(c);
    navigator.clipboard.writeText(msg);
    toast.success("Credenciais copiadas!");
  }

  function enviarCredenciaisWhatsApp(c: any) {
    const msg = montarTextoCredenciais(c);
    navigator.clipboard.writeText(msg);
    if (c.telefone) {
      window.open(`${whatsappLink(c.telefone)}?text=${encodeURIComponent(msg)}`, "_blank");
      toast.success("Abrindo WhatsApp com as credenciais...");
    } else {
      toast.success("Credenciais copiadas! (Telefone não informado)");
    }
  }

  async function togglePagamento(c: any) {
    const novo = c.status_pagamento === "pago" ? "devendo" : "pago";
    const { error } = await supabase.from("clientes").update({ status_pagamento: novo }).eq("id", c.id);
    if (error) return toast.error(error.message);

    try {
      const user = (await supabase.auth.getUser()).data.user;
      if (user) {
        if (novo === "pago") {
          const { data: pend } = await supabase
            .from("historico_renovacoes")
            .select("id, valor_pendente, custo, created_at")
            .eq("cliente_id", c.id)
            .eq("status_pagamento", "devendo" as any)
            .neq("status", "cancelada")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const valor = Number((pend as any)?.valor_pendente || c.valor_pago || 0);
          const custoH = Number((pend as any)?.custo || 0);
          const isSameDay = pend && toISODate(new Date((pend as any).created_at)) === toISODate(new Date());

          if (pend && isSameDay) {
            // Cadastrado hoje como devendo e pago hoje: atualiza o mesmo registro
            await supabase.from("historico_renovacoes").update({
              status_pagamento: "pago" as any,
              valor_recebido: valor,
              valor_pendente: 0,
              lucro: valor - custoH,
              pago_em: new Date().toISOString(),
            } as any).eq("id", (pend as any).id);
          } else {
            // Cadastrado em data anterior: o custo já foi debitado na data passada.
            // Hoje dá baixa na pendência e lança o recebimento no dia atual.
            if (pend) {
              await supabase.from("historico_renovacoes").update({
                status_pagamento: "pago" as any,
                valor_pendente: 0,
                pago_em: new Date().toISOString(),
              } as any).eq("id", (pend as any).id);
            }
            await supabase.from("historico_renovacoes").insert({
              user_id: user.id,
              cliente_id: c.id,
              dias_adicionados: 0,
              valor_recebido: valor,
              valor_pendente: 0,
              custo: 0, // Custo já deduzido na criação/renovação
              lucro: valor, // Entra integralmente como faturamento e lucro do dia de hoje
              vencimento_anterior: c.data_vencimento,
              vencimento_novo: c.data_vencimento,
              status_pagamento: "pago" as any,
              pago_em: new Date().toISOString(),
            } as any);
          }
        } else {
          // Revertendo para devendo:
          // Se houver lançamento de recebimento avulso (dias_adicionados = 0), cancela
          const { data: recHoje } = await supabase
            .from("historico_renovacoes")
            .select("id")
            .eq("cliente_id", c.id)
            .eq("dias_adicionados", 0)
            .eq("status_pagamento", "pago" as any)
            .neq("status", "cancelada")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (recHoje) {
            await supabase.from("historico_renovacoes").update({
              status: "cancelada" as any,
              cancelado_em: new Date().toISOString(),
            } as any).eq("id", (recHoje as any).id);
          }

          // Restaura valor_pendente na renovação base
          const { data: ult } = await supabase
            .from("historico_renovacoes")
            .select("id, custo")
            .eq("cliente_id", c.id)
            .neq("status", "cancelada")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (ult) {
            await supabase.from("historico_renovacoes").update({
              status_pagamento: "devendo" as any,
              valor_pendente: Number(c.valor_pago || 0),
              valor_recebido: 0,
              lucro: -Number((ult as any).custo || 0),
              pago_em: null,
            } as any).eq("id", (ult as any).id);
          }
        }
      }
    } catch {
      // não bloqueia
    }
    await logAudit({ categoria: "financeiro", acao: "alterar_pagamento", descricao: `Pagamento de "${c.nome}" alterado para ${novo.toUpperCase()}`, entidade: "clientes", entidade_id: c.id, entidade_nome: c.nome, dados_anteriores: { status_pagamento: c.status_pagamento }, dados_novos: { status_pagamento: novo } });
    toast.success(novo === "pago" ? "Marcado como PAGO — faturamento atualizado" : "Marcado como DEVENDO");
    qc.invalidateQueries({ queryKey: ["clientes"] });
    qc.invalidateQueries({ queryKey: ["historico"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores"] });
    qc.invalidateQueries({ queryKey: ["clientes-devedores-count"] });
  }

  type ExportKind =
    | "todos"
    | "ativos"
    | "em_dia"
    | "vencimento_futuro"
    | "pagos"
    | "pendentes"
    | "vence_hoje"
    | "vence_amanha"
    | "vence_2d"
    | "vencidos_1d"
    | "vencidos_2d"
    | "todos_vencidos";

  function exportar(kind: ExportKind) {
    let rows: any[] = [];
    let rotulo = "";

    if (kind === "todos") {
      rows = (clientes as any[]);
      rotulo = "baixar-todos";
    } else if (kind === "ativos") {
      rows = clientesAtivos;
      rotulo = "todos-os-ativos";
    } else if (kind === "em_dia") {
      rows = (clientes as any[]).filter((c: any) => {
        const d = diasParaVencer(c.data_vencimento);
        return (d === null || d >= 0) && c.status !== "cancelado" && c.status !== "suspenso";
      });
      rotulo = "em-dia";
    } else if (kind === "vencimento_futuro") {
      rows = (clientes as any[]).filter((c: any) => {
        const d = diasParaVencer(c.data_vencimento);
        return d !== null && d > 0 && c.status !== "cancelado" && c.status !== "suspenso";
      });
      rotulo = "vencimento-futuro";
    } else if (kind === "pagos") {
      rows = (clientes as any[]).filter((c: any) => c.status_pagamento === "pago");
      rotulo = "pagos";
    } else if (kind === "pendentes") {
      rows = (clientes as any[]).filter((c: any) => c.status_pagamento === "devendo");
      rotulo = "pendentes";
    } else if (kind === "vence_hoje") {
      rows = (clientes as any[]).filter((c: any) => diasParaVencer(c.data_vencimento) === 0);
      rotulo = "vencendo-so-hoje";
    } else if (kind === "vence_amanha") {
      rows = (clientes as any[]).filter((c: any) => diasParaVencer(c.data_vencimento) === 1);
      rotulo = "vencendo-amanha";
    } else if (kind === "vence_2d") {
      rows = (clientes as any[]).filter((c: any) => diasParaVencer(c.data_vencimento) === 2);
      rotulo = "vencem-em-2-dias";
    } else if (kind === "vencidos_1d") {
      rows = (clientes as any[]).filter((c: any) => diasParaVencer(c.data_vencimento) === -1);
      rotulo = "vencidos-ha-1-dia";
    } else if (kind === "vencidos_2d") {
      rows = (clientes as any[]).filter((c: any) => diasParaVencer(c.data_vencimento) === -2);
      rotulo = "vencidos-ha-2-dias";
    } else if (kind === "todos_vencidos") {
      rows = (clientes as any[]).filter((c: any) => {
        const d = diasParaVencer(c.data_vencimento);
        return (d !== null && d < 0) || (c.status === "vencido" && (d === null || d < 0));
      });
      rotulo = "todos-os-vencidos";
    }

    if (rows.length === 0) {
      return toast.info("Nenhum cliente encontrado para este filtro de exportação.");
    }

    const ordenados = [...rows].sort((a: any, b: any) => {
      const va = a.data_vencimento ? new Date(a.data_vencimento).getTime() : Infinity;
      const vb = b.data_vencimento ? new Date(b.data_vencimento).getTime() : Infinity;
      if (va !== vb) return va - vb;
      return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR", { sensitivity: "base" });
    });
    const sim = (v: any) => (v ? "Sim" : "Não");
    // AOA garante que TODAS as colunas apareçam sempre, na mesma ordem do cabeçalho.
    const linhas = ordenados.map((c: any) => {
      const d = diasParaVencer(c.data_vencimento);
      const custo = custoCliente(c, historico);
      return [
        c.nome ?? "",
        c.codigo_cliente ?? "",
        c.telefone ? maskPhoneBR(c.telefone) : "",
        c.servidor?.nome ?? "",
        formatDateTimeBR(c.data_inicio),
        formatDateBR(c.data_vencimento),
        c.status ?? "",
        c.status_pagamento ?? "",
        custo,
        Number(c.valor_pago || 0),
        Number(c.valor_pago || 0) - custo,
        c.mac ?? "",
        c.device ?? "",
        c.aplicativo ?? "",
        c.observacao ?? "",
        c.servidor?.categoria ?? "",
        d ?? "",
        d === null ? "Sem vencimento" : d < 0 ? `Vencido há ${Math.abs(d)} dia(s)` : d === 0 ? "Vence hoje" : `Faltam ${d} dia(s)`,
        sim(c.lembrete_no_dia),
        sim(c.lembrete_1_dia_antes),
        sim(c.lembrete_vencimento),
        sim(c.lembrete_apos),
        formatDateTimeBR(c.created_at),
        formatDateTimeBR(c.updated_at),
        c.id,
      ];
    });
    const data = linhas;
    const ws = XLSX.utils.aoa_to_sheet([COLUNAS_EXPORT, ...linhas]);
    ws["!cols"] = COLUNAS_EXPORT.map(() => ({ wch: 18 }));
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: COLUNAS_EXPORT.length - 1 } }) };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Clientes");
    XLSX.writeFile(wb, `clientes-${rotulo}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success(`Exportado com sucesso (${linhas.length} clientes)`);
    logAudit({ categoria: "exportacao", acao: "exportar", descricao: `Exportação de clientes (${rotulo})`, entidade: "clientes", metadata: { kind, total: rows.length } });
  }

  async function importar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<any>(ws);
    e.target.value = "";
    if (rows.length === 0) return toast.error("Planilha vazia.");
    const MAX_ROWS = 5000;
    if (rows.length > MAX_ROWS) {
      return toast.error(`Limite de ${MAX_ROWS} clientes por importação. Sua planilha tem ${rows.length} linhas.`);
    }
    setImportOpen(true);
    setImportLoading(true);
    setImportRows([]);
    setImportMapping([]);
    setImportUnmapped([]);
    try {
      // Normaliza em blocos para suportar planilhas grandes (até 5000 linhas)
      // sem estourar o limite de payload do servidor.
      const CHUNK = 500;
      const servs = (servidores as any[]).map((s) => ({ id: s.id, nome: s.nome }));
      let allRows: NormalizedRow[] = [];
      let mapping: any[] = [];
      let unmapped: string[] = [];
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK) as Record<string, unknown>[];
        const res = await normalizeImportRows({ data: { rows: slice, servidores: servs } });
        allRows = allRows.concat(res.rows);
        if (i === 0) {
          mapping = res.mapping ?? [];
          unmapped = res.unmapped ?? [];
        }
      }
      setImportRows(allRows);
      setImportMapping(mapping);
      setImportUnmapped(unmapped);
    } catch (err: any) {
      toast.error(err?.message ?? "Falha ao processar planilha");
      setImportOpen(false);
    } finally {
      setImportLoading(false);
    }
  }

  async function confirmImport(rows: NormalizedRow[]) {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    const codigosLote = atribuirCodigosEmLote(
      rows.map((r) => ({ nome: r.nome || "Sem nome", telefone: r.telefone || "" })),
      clientes as any[]
    );
    const toPayload = (r: NormalizedRow, idx: number, incluirCodigo = true) => ({
      user_id: user.id,
      nome: r.nome || "Sem nome",
      ...(incluirCodigo ? { codigo_cliente: codigosLote[idx] } : {}),
      telefone: r.telefone || "",
      servidor_id: r.servidor_id,
      data_inicio: r.data_inicio ?? undefined,
      data_vencimento: r.data_vencimento,
      status: r.status as any,
      status_pagamento: r.status_pagamento as any,
      valor_pago: r.valor_pago,
      mac: r.mac,
      device: r.device,
      aplicativo: r.aplicativo,
      observacao: r.observacao,
    });

    // Insert in smaller batches so the UI can render progress between chunks.
    // On batch failure, fall back to per-row inserts to isolate bad rows.
    const BATCH = 100;
    const total = rows.length;
    let done = 0;
    let ok = 0;
    let fail = 0;
    let incluirCodigo = true;
    const failures: { nome: string; msg: string }[] = [];

    setImporting(true);
    setImportProgress({ total, done: 0, ok: 0, fail: 0 });
    // Yield to the browser so the progress bar shows before the first insert
    await new Promise((r) => setTimeout(r, 0));

    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const chunkRows = rows.slice(i, i + BATCH);
        let chunk = chunkRows.map((r, j) => toPayload(r, i + j, incluirCodigo));
        let { error } = await supabase.from("clientes").insert(chunk);
        if (
          error &&
          incluirCodigo &&
          (error.code === "PGRST204" || /codigo_cliente/i.test(error.message || ""))
        ) {
          incluirCodigo = false;
          chunk = chunkRows.map((r, j) => toPayload(r, i + j, false));
          ({ error } = await supabase.from("clientes").insert(chunk));
        }
        if (!error) {
          ok += chunk.length;
          done += chunk.length;
        } else {
          for (let j = 0; j < chunk.length; j++) {
            const { error: e2 } = await supabase.from("clientes").insert(chunk[j]);
            if (e2) {
              failures.push({ nome: chunkRows[j].nome || `(linha ${i + j + 1})`, msg: e2.message });
              fail++;
            } else {
              ok++;
            }
            done++;
            if (done % 25 === 0) {
              setImportProgress({ total, done, ok, fail });
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        }
        setImportProgress({ total, done, ok, fail });
        await new Promise((r) => setTimeout(r, 0));
        // Pausa leve a cada 50 registros processados para não travar a UI
        if (Math.floor(done / 50) > Math.floor((done - chunkRows.length) / 50)) {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    } finally {
      setImporting(false);
    }

    if (ok > 0) toast.success(`${ok} cliente(s) importado(s)!`);
    await logAudit({ categoria: "importacao", acao: "importar", descricao: `Importação de clientes concluída`, entidade: "clientes", metadata: { total, ok, fail } });
    if (failures.length > 0) {
      toast.error(`${failures.length} linha(s) com erro. Corrija manualmente. Ex: ${failures[0].nome} — ${failures[0].msg}`);
      console.error("Falhas na importação:", failures);
    }
    qc.invalidateQueries({ queryKey: ["clientes"] });
    if (failures.length === 0) {
      setImportOpen(false);
      setImportProgress(null);
    }
  }

  function baixarModelo() {
    const exemplo = [
      {
        Cliente: "João da Silva",
        Telefone: "11999999999",
        Servidor: (servidores as any[])[0]?.nome ?? "UNITV 01",
        "Data Início": formatDateTimeBR(new Date()),
        Vencimento: formatDateBR(new Date()),
        Status: "ativo",
        Pagamento: "pago",
        Custo: 9,
        "Valor Pago": 30,
        Lucro: 21,
        MAC: "00:1A:2B:3C:4D:5E",
        Device: "Smart TV Samsung",
        Aplicativo: "IBO Player",
        "Observação": "Cliente exemplo - remova esta linha",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(exemplo, {
      header: COLUNAS_PADRAO,
    });
    ws["!cols"] = COLUNAS_PADRAO.map(() => ({ wch: 18 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Clientes");
    XLSX.writeFile(wb, "modelo-importacao-clientes.xlsx");
    toast.success("Modelo baixado!");
  }

  async function atualizarDaPlanilha(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<any>(ws);
    e.target.value = "";
    if (rows.length === 0) return toast.error("Planilha vazia.");

    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return toast.error("Sessão expirada");

    // Normaliza via server fn em blocos
    const CHUNK = 500;
    const servs = (servidores as any[]).map((s) => ({ id: s.id, nome: s.nome }));
    let normRows: NormalizedRow[] = [];
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK) as Record<string, unknown>[];
        const res = await normalizeImportRows({ data: { rows: slice, servidores: servs } });
        normRows = normRows.concat(res.rows);
      }
    } catch (err: any) {
      return toast.error(err?.message ?? "Falha ao processar planilha");
    }

    const normKey = (s: string) =>
      String(s ?? "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    const digits = (s: string) => String(s ?? "").replace(/\D/g, "");

    const byNome = new Map<string, any>();
    const byTel = new Map<string, any>();
    for (const c of clientes as any[]) {
      const kn = normKey(c.nome);
      if (kn) byNome.set(kn, c);
      const kt = digits(c.telefone);
      if (kt) byTel.set(kt, c);
    }

    const total = normRows.length;
    let done = 0, updated = 0, skipped = 0, notFound = 0;
    setUpdateProgress({ total, done: 0, updated: 0, skipped: 0, notFound: 0 });
    await new Promise((r) => setTimeout(r, 0));

    const FIELDS: (keyof NormalizedRow)[] = [
      "telefone", "servidor_id", "data_inicio", "data_vencimento",
      "status", "status_pagamento", "valor_pago",
      "mac", "device", "aplicativo", "observacao",
    ];

    for (const r of normRows) {
      done++;
      const existing =
        byNome.get(normKey(r.nome)) ||
        (r.telefone ? byTel.get(digits(r.telefone)) : undefined);
      if (!existing) { notFound++; continue; }

      const patch: Record<string, any> = {};
      for (const f of FIELDS) {
        const val = (r as any)[f];
        const isEmpty = val === null || val === undefined || val === "" || (typeof val === "number" && val === 0 && f === "valor_pago" && Number(existing.valor_pago || 0) > 0);
        if (isEmpty) continue;
        const cur = (existing as any)[f];
        const curCmp = cur ?? "";
        const valCmp = val ?? "";
        if (f === "data_vencimento") {
          const curD = String(existing.data_vencimento || "").substring(0, 10);
          const newD = String(val || "").substring(0, 10);
          if (curD && newD && curD > newD) {
            continue; // Não regride data de vencimento já renovada no sistema
          }
        }
        if (String(curCmp) !== String(valCmp)) patch[f] = val;
      }

      if (patch.data_vencimento) {
        const d = diasParaVencer(patch.data_vencimento);
        patch.status = d === null || d >= 0 ? "ativo" : "vencido";
      }

      if (Object.keys(patch).length === 0) {
        skipped++;
      } else {
        const { error } = await supabase.from("clientes").update(patch as any).eq("id", existing.id);
        if (error) {
          console.error("Falha ao atualizar", existing.nome, error);
          skipped++;
        } else {
          updated++;
        }
      }

      if (done % 25 === 0) {
        setUpdateProgress({ total, done, updated, skipped, notFound });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    setUpdateProgress({ total, done, updated, skipped, notFound });
    await new Promise((r) => setTimeout(r, 400));
    setUpdateProgress(null);

    if (updated > 0) toast.success(`${updated} cliente(s) atualizado(s).`);
    await logAudit({ categoria: "importacao", acao: "atualizar_planilha", descricao: `Atualização em massa via planilha`, entidade: "clientes", metadata: { total, updated, skipped, notFound } });
    if (notFound > 0) toast.warning(`${notFound} não encontrado(s) pelo nome/telefone.`);
    if (updated === 0 && notFound === 0) toast.info("Nenhuma divergência encontrada.");
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  function handleSelectSearchCliente(cliente: any, destino: { filtro?: string }) {
    const contas = encontrarTodasContasCliente(cliente, clientes as any[]);
    const hasMixed = contas.some((a: any) => !isClienteAtivo(a));
    const baseQuery =
      extrairNomeBaseCliente(String(cliente.nome ?? "")).base || cliente.nome || "";
    setQ(baseQuery);
    setFiltro(
      destino.filtro && destino.filtro !== "todos"
        ? destino.filtro
        : hasMixed
        ? "todos_cadastros"
        : "todos"
    );
    setServidorFiltro("todos");
    setHighlightedId(cliente.id);
    setLoadedCount((prev) => Math.max(prev, contas.length));
    setPage(1);
  }

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Users className="h-6 w-6 text-primary"/> Clientes Ativos</h1>
          <p className="text-sm text-muted-foreground">Cadastro e gerenciamento completo dos clientes ativos</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={importar} />
          <input ref={updateFileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={atualizarDaPlanilha} />
          <Button variant="outline" size="sm" onClick={baixarModelo}><FileDown className="h-4 w-4 mr-1"/> Modelo</Button>
          <Button variant="outline" size="sm" onClick={() => updateFileRef.current?.click()} title="Atualiza apenas dados divergentes de clientes existentes"><RefreshCw className="h-4 w-4 mr-1"/> Atualizar</Button>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4 mr-1"/> Importar</Button>
          <GerarCodigosButton clientes={clientes as any[]} />
          <Button size="sm" onClick={newCliente}><Plus className="h-4 w-4 mr-1"/> Novo cliente</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="destructive" size="sm" title="Opções de exclusão em massa">
                <Trash className="h-4 w-4 mr-1"/> Excluir…
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={excluirTodosClientes}>Excluir TODOS os clientes</DropdownMenuItem>
              <DropdownMenuItem onClick={toggleSelectionMode}>
                {selectionMode ? "Cancelar seleção" : "Selecionar para excluir"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {selectionMode && (
        <Card className="p-2 flex items-center justify-between gap-2 border-red-500/40 bg-red-500/5">
          <div className="text-sm">
            <span className="font-semibold">{selected.size}</span> selecionado(s) de {filtered.length} visível(is)
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={toggleSelectAllVisible}>
              {filtered.length > 0 && filtered.every((c: any) => selected.has(c.id)) ? "Desmarcar todos" : "Marcar todos visíveis"}
            </Button>
            <Button size="sm" variant="outline" onClick={toggleSelectionMode}>Cancelar</Button>
            <Button size="sm" variant="destructive" onClick={excluirSelecionados} disabled={selected.size === 0}>
              <Trash className="h-4 w-4 mr-1"/> Excluir selecionados ({selected.size})
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
        <StatCard size="xs" label="Total Ativos" value={stats.total} icon={Users} tone="blue" />
        <StatCard size="xs" label="Vencidos há 1 dia" value={stats.vencidos1} icon={AlertTriangle} tone="red" />
        <StatCard size="xs" label="Vencidos há 2 dias" value={stats.vencidos2} icon={AlertTriangle} tone="red" />
        <StatCard size="xs" label="Vence hoje" value={stats.hoje} icon={Clock} tone="orange" />
        <StatCard size="xs" label="Vence amanhã" value={stats.amanha} icon={CalendarClock} tone="purple" />
        <StatCard size="xs" label="Vence em 2 dias" value={stats.em2dias} icon={CalendarPlus} tone="purple" />
        <StatCard size="xs" label="Pagos" value={stats.pagos} icon={CheckCircle2} tone="green" />
        <StatCard size="xs" label="Pendentes" value={stats.pendentes} icon={AlertTriangle} tone="yellow" />
      </div>

      <Card className="p-2 flex flex-wrap gap-2 items-center">
        <UniversalClienteSearchInput
          value={q}
          onChange={(val) => {
            setQ(val);
            setHighlightedId(null);
            setPage(1);
          }}
          currentArea="clientes"
          onSelectLocal={handleSelectSearchCliente}
          className="flex-1 min-w-[200px]"
          inputClassName="h-9"
        />
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="w-[190px] h-9"><SelectValue/></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos ativos ({clientesAtivos.length})</SelectItem>
            <SelectItem value="ativos">Em dia (vencimento futuro)</SelectItem>
            <SelectItem value="hoje">Vencendo hoje ({stats.hoje})</SelectItem>
            <SelectItem value="amanha">Vencendo amanhã ({stats.amanha})</SelectItem>
            <SelectItem value="em2dias">Vence em 2 dias ({stats.em2dias})</SelectItem>
            <SelectItem value="pagos">Pagos ({stats.pagos})</SelectItem>
            <SelectItem value="devendo">Pendentes (devendo) ({stats.pendentes})</SelectItem>
            {stats.cancelados > 0 && <SelectItem value="cancelado">Cancelados ({stats.cancelados})</SelectItem>}
            {stats.suspensos > 0 && <SelectItem value="suspenso">Suspensos ({stats.suspensos})</SelectItem>}
            <SelectItem value="todos_cadastros">Todos os cadastros ({(clientes as any[]).length})</SelectItem>
          </SelectContent>
        </Select>
        <Select value={servidorFiltro} onValueChange={setServidorFiltro}>
          <SelectTrigger className="w-[170px] h-9">
            <SelectValue placeholder="Servidor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos servidores</SelectItem>
            <ServidorSelectItems servidores={servidores as any[]} />
          </SelectContent>
        </Select>
        <DensityToggle value={density} onChange={setDensity} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-9" title="Escolher colunas">
              <Columns3 className="h-4 w-4 mr-1" /> Colunas
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel>Exibir colunas</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {COLUNAS_TABELA.map((col) => (
              <DropdownMenuItem key={col} onSelect={(e) => { e.preventDefault(); toggleCol(col); }}>
                <input type="checkbox" className="mr-2" checked={showCol(col)} readOnly />
                {col}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Card>

      <Card className="overflow-hidden">
        <div className={`overflow-x-auto ${densityClass(density)}`}>
          <Table>
            <TableHeader className="bg-primary/10">
              <TableRow>
                {selectionMode && (
                  <TableHead className="w-8">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos visíveis"
                      checked={filtered.length > 0 && filtered.every((c: any) => selected.has(c.id))}
                      onChange={toggleSelectAllVisible}
                    />
                  </TableHead>
                )}
                <TableHead>Cliente</TableHead>
                {showCol("Código") && <TableHead className="whitespace-nowrap">Código</TableHead>}
                {showCol("Celular") && <TableHead className="whitespace-nowrap">Celular</TableHead>}
                {showCol("Servidor") && <TableHead>Servidor</TableHead>}
                {showCol("Início") && <TableHead>Início</TableHead>}
                {showCol("Vencimento") && <TableHead>Vencimento</TableHead>}
                {showCol("Status") && <TableHead>Status</TableHead>}
                {showCol("Dias") && <TableHead>Dias</TableHead>}
                {showCol("Pgto") && <TableHead>Pgto</TableHead>}
                {showCol("Custo") && <TableHead>Custo</TableHead>}
                {showCol("Valor") && <TableHead>Valor</TableHead>}
                {showCol("Lucro") && <TableHead>Lucro</TableHead>}
                {showCol("MAC / Login") && <TableHead>MAC / Login</TableHead>}
                {showCol("Device / Senha") && <TableHead>Device / Senha</TableHead>}
                {showCol("App") && <TableHead>App</TableHead>}
                {showCol("Observações") && <TableHead>Observações</TableHead>}
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageItems.map((c: any) => {
                const dias = diasParaVencer(c.data_vencimento);
                const custo = custoCliente(c, historico);
                const lucro = Number(c.valor_pago) - custo;
                const sm = statusMeta(c.status);
                const contasVinculadas = encontrarContasVinculadas(c, clientes);
                const contasTodas = encontrarTodasContasCliente(c, clientes);
                const isMulti = contasVinculadas.length > 1;
                const showTotalContasBadge = contasTodas.length > 1;
                const creds = getClientCredentials(c);
                const macOrLogin = creds.mac || creds.usuario || c.mac || "";
                const deviceOrSenha = creds.device || creds.senha || c.device || "";
                return (
                  <TableRow
                    key={c.id}
                    className={cn(
                      "text-xs",
                      highlightedId === c.id
                        ? "bg-primary/20 ring-1 ring-inset ring-primary/50"
                        : grupoClienteInfo?.ids.has(c.id)
                        ? "bg-primary/10 ring-1 ring-inset ring-primary/25"
                        : undefined
                    )}
                  >
                    {selectionMode && (
                      <TableCell className="w-8">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${c.nome}`}
                          checked={selected.has(c.id)}
                          onChange={() => toggleSelected(c.id)}
                        />
                      </TableCell>
                    )}
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <CopyableCell value={c.nome} />
                        {showTotalContasBadge && (
                          <Badge
                            className="text-[10px] px-1.5 py-0 bg-purple-500/15 border border-purple-500/30 text-purple-400 font-semibold cursor-help"
                            title={`Cliente com ${contasTodas.length} contas cadastradas (${contasTodas.map((a: any) => `${a.nome} - Venc: ${formatDateBR(a.data_vencimento)}`).join(', ')})`}
                          >
                            {contasTodas.length} Contas
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    {showCol("Código") && (
                      <TableCell className="font-mono font-semibold text-primary whitespace-nowrap">
                        <CopyableCell value={c.codigo_cliente ? String(c.codigo_cliente).toUpperCase() : null} />
                      </TableCell>
                    )}
                    {showCol("Celular") && <TableCell>
                      {c.telefone ? (
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                          <DropdownMenu>
                            <DropdownMenuTrigger className="text-blue-400 hover:underline whitespace-nowrap">{maskPhoneBR(c.telefone)}</DropdownMenuTrigger>
                            <DropdownMenuContent>
                              <DropdownMenuItem onClick={() => window.open(whatsappLink(c.telefone), "_blank")}>Abrir WhatsApp</DropdownMenuItem>
                              <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(c.telefone); toast.success("Copiado"); }}>Copiar</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          <button
                            type="button"
                            title="Copiar celular"
                            onClick={() => { navigator.clipboard.writeText(c.telefone); toast.success("Celular copiado"); }}
                            className="h-6 w-6 rounded-md grid place-items-center hover:bg-accent shrink-0"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      ) : "-"}
                    </TableCell>}
                    {showCol("Servidor") && (
                      <TableCell>
                        <div className="flex items-center gap-1 flex-nowrap">
                          <ServidorCombobox
                            servidores={servidores as any[]}
                            value={c.servidor_id}
                            onValueChange={(sid) => changeServidor(c.id, sid)}
                            trigger={
                              <button
                                type="button"
                                className="text-blue-400 hover:underline truncate max-w-[130px] text-left text-xs font-medium inline-flex items-center gap-1 group cursor-pointer"
                                title="Clique para pesquisar na lupinha e alterar servidor"
                              >
                                <Search className="h-3 w-3 opacity-60 group-hover:opacity-100 shrink-0 text-blue-400" />
                                <span className="truncate">{c.servidor?.nome ?? "Selecionar"}</span>
                              </button>
                            }
                          />
                          {c.servidor?.nome && (
                            <button
                              type="button"
                              title="Copiar servidor"
                              onClick={() => { navigator.clipboard.writeText(c.servidor.nome); toast.success("Servidor copiado"); }}
                              className="h-6 w-6 rounded-md grid place-items-center hover:bg-accent shrink-0"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          )}
                          <ServidorSiteButton
                            servidor={c.servidor_id ? (servidoresMap.get(c.servidor_id) || c.servidor) : c.servidor}
                          />
                        </div>
                      </TableCell>
                    )}
                    {showCol("Início") && (
                      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                        <CopyableCell value={c.data_inicio ? formatDateBR(c.data_inicio) : null} />
                      </TableCell>
                    )}
                    {showCol("Vencimento") && (
                      <TableCell className="whitespace-nowrap">
                        <VencimentoCopyPill dataVencimento={c.data_vencimento} />
                      </TableCell>
                    )}
                    {showCol("Status") && <TableCell className="whitespace-nowrap">{(() => {
                      let cls = `${sm.color} border`;
                      let label: string = sm.label;
                      if (dias !== null) {
                        if (dias < 0) { cls = "bg-red-600 text-white border border-red-500 shadow-xs"; label = "VENCIDO"; }
                        else if (dias === 0) { cls = "bg-amber-500 text-slate-950 border border-amber-400 shadow-xs"; label = "VENCE HOJE"; }
                        else if (dias === 1) { cls = "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"; label = "VENCE 1"; }
                        else if (dias === 2) { cls = "bg-blue-500/20 text-blue-400 border border-blue-500/40"; label = "VENCE 2"; }
                        else { cls = "bg-emerald-600 text-white border border-emerald-500 shadow-xs"; label = "ATIVO"; }
                      }
                      return <Badge className={`${cls} text-[10px] px-2 py-0.5 font-extrabold whitespace-nowrap`}>{label}</Badge>;
                    })()}</TableCell>}
                    {showCol("Dias") && (
                      <TableCell className="whitespace-nowrap">
                        <ValidadeDiasPill dataVencimento={c.data_vencimento} />
                      </TableCell>
                    )}
                    {showCol("Pgto") && <TableCell className="whitespace-nowrap">
                      <Badge className={`${c.status_pagamento === "pago" ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40" : "bg-red-500/20 text-red-400 border border-red-500/40"} text-[10px] px-1.5 py-0.5 font-semibold whitespace-nowrap`}>
                        {c.status_pagamento === "pago" ? "PAGO" : "DEVENDO"}
                      </Badge>
                    </TableCell>}
                    {showCol("Custo") && <TableCell className="text-red-400">{currencyBRL(custo)}</TableCell>}
                    {showCol("Valor") && <TableCell className="text-emerald-400">{currencyBRL(c.valor_pago)}</TableCell>}
                    {showCol("Lucro") && <TableCell className={lucro >= 0 ? "text-blue-400 font-semibold" : "text-red-400 font-semibold"}>{currencyBRL(lucro)}</TableCell>}
                    {showCol("MAC / Login") && <TableCell className="font-mono">
                      <CopyableCell value={macOrLogin} />
                    </TableCell>}
                    {showCol("Device / Senha") && <TableCell className="font-mono">
                      <CopyableCell value={deviceOrSenha} />
                    </TableCell>}
                    {showCol("App") && (
                      <TableCell>
                        {c.aplicativo ? (() => {
                          const siteUrl = findAppSiteUrl(c.aplicativo, sitesApps.length > 0 ? sitesApps : catalogoApps);
                          if (siteUrl) {
                            return (
                              <a
                                href={siteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Abrir site oficial do ${c.aplicativo}`}
                                className="inline-flex items-center gap-1 text-primary hover:text-primary/80 hover:underline font-medium group transition-colors"
                              >
                                <span>{c.aplicativo}</span>
                                <ExternalLink className="h-3 w-3 opacity-60 group-hover:opacity-100 transition-opacity shrink-0" />
                              </a>
                            );
                          }
                          return <span>{c.aplicativo}</span>;
                        })() : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </TableCell>
                    )}
                    {showCol("Observações") && (
                      <TableCell className="max-w-[200px] truncate" title={c.observacao || ""}>
                        <CopyableCell value={c.observacao} />
                      </TableCell>
                    )}
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1 justify-end">
                        <IconBtn title="Editar" onClick={() => editCliente(c)}><Pencil className="h-3.5 w-3.5"/></IconBtn>
                        <IconBtn title="Renovar / Adicionar Dias" onClick={() => { setRenovCliente(c); setRenovOpen(true); }}>
                          <RefreshCw className="h-3.5 w-3.5"/>
                        </IconBtn>
                        <IconBtn
                          title="Copiar comprovante"
                          onClick={() => copiarComprovante(c, true)}
                        >
                          <ClipboardCopy className="h-3.5 w-3.5 text-emerald-400"/>
                        </IconBtn>
                        <IconBtn title="Reverter renovação" onClick={() => reverterRenovacao(c)}><Undo2 className="h-3.5 w-3.5 text-amber-400"/></IconBtn>
                        <IconBtn
                          title={c.status_pagamento === "pago" ? "Marcar como DEVENDO" : "Marcar como PAGO"}
                          onClick={() => togglePagamento(c)}
                        >
                          <DollarIcon className={`h-3.5 w-3.5 ${c.status_pagamento === "pago" ? "text-emerald-400" : "text-red-400"}`}/>
                        </IconBtn>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" title="Mais ações" className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted">
                              <MoreVertical className="h-4 w-4"/>
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-60">
                            <DropdownMenuLabel className="truncate">{c.nome}</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => ficha(c)}><Eye className="h-4 w-4 mr-2"/>Visualizar</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => editCliente(c)}><Pencil className="h-4 w-4 mr-2"/>Editar</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => duplicate(c)}><Copy className="h-4 w-4 mr-2"/>Duplicar cliente</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { setRenovCliente(c); setRenovOpen(true); }}><RefreshCw className="h-4 w-4 mr-2"/>Renovar</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { setAtivCliente(c); setAtivOpen(true); }}><Smartphone className="h-4 w-4 mr-2"/>Ativar aplicativo</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {isMulti ? (
                              <>
                                <DropdownMenuItem onClick={() => copiarComprovante(c, false)} className="font-semibold text-emerald-400">
                                  <ClipboardCopy className="h-4 w-4 mr-2 text-emerald-400"/>
                                  Copiar Comprovante Coletivo ({contasVinculadas.length} contas)
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => copiarComprovante(c, true)}>
                                  <ClipboardCopy className="h-4 w-4 mr-2"/>
                                  Copiar Comprovante Individual
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!c.telefone} onClick={() => enviarComprovanteWhatsApp(c, false)} className="font-semibold text-emerald-400">
                                  <MessageCircle className="h-4 w-4 mr-2 text-emerald-400"/>
                                  Enviar Comprovante Coletivo (WhatsApp)
                                </DropdownMenuItem>
                                <DropdownMenuItem disabled={!c.telefone} onClick={() => enviarComprovanteWhatsApp(c, true)}>
                                  <MessageCircle className="h-4 w-4 mr-2"/>
                                  Enviar Comprovante Individual (WhatsApp)
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleGerarImagemVencimento(c, false)}>
                                  <Download className="h-4 w-4 mr-2 text-cyan-400"/>
                                  Gerar PNG Coletivo ({contasVinculadas.length} contas)
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleCopiarImagemVencimento(c, false)}>
                                  <Copy className="h-4 w-4 mr-2 text-cyan-400"/>
                                  Copiar PNG Coletivo ({contasVinculadas.length} contas)
                                </DropdownMenuItem>
                              </>
                            ) : (
                              <>
                                <DropdownMenuItem onClick={() => copiarComprovante(c, true)}><ClipboardCopy className="h-4 w-4 mr-2"/>Copiar comprovante (Texto)</DropdownMenuItem>
                                <DropdownMenuItem disabled={!c.telefone} onClick={() => enviarComprovanteWhatsApp(c, true)}><MessageCircle className="h-4 w-4 mr-2 text-emerald-400"/>Enviar comprovante (WhatsApp)</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleGerarImagemVencimento(c, true)}><Download className="h-4 w-4 mr-2 text-emerald-400"/>Gerar o PNG</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleCopiarImagemVencimento(c, true)}><Copy className="h-4 w-4 mr-2 text-cyan-400"/>Copiar o PNG</DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => enviarCredenciais(c)}><Send className="h-4 w-4 mr-2"/>Copiar credenciais</DropdownMenuItem>
                            <DropdownMenuItem disabled={!c.telefone} onClick={() => enviarCredenciaisWhatsApp(c)}><MessageCircle className="h-4 w-4 mr-2 text-emerald-400"/>Enviar credenciais (WhatsApp)</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(c.nome ?? ""); toast.success("Nome copiado"); }}><User className="h-4 w-4 mr-2"/>Copiar nome</DropdownMenuItem>
                            <DropdownMenuItem disabled={!c.telefone} onClick={() => { navigator.clipboard.writeText(c.telefone ?? ""); toast.success("Telefone copiado"); }}><Phone className="h-4 w-4 mr-2"/>Copiar telefone</DropdownMenuItem>
                            <DropdownMenuItem disabled={!c.mac} onClick={() => { navigator.clipboard.writeText(c.mac ?? ""); toast.success("Conta copiada"); }}><Copy className="h-4 w-4 mr-2"/>Copiar Conta</DropdownMenuItem>
                            <DropdownMenuItem disabled={!c.device} onClick={() => { navigator.clipboard.writeText(c.device ?? ""); toast.success("Senha copiada"); }}><Copy className="h-4 w-4 mr-2"/>Copiar Senha</DropdownMenuItem>
                            <DropdownMenuItem disabled={!c.telefone} onClick={() => window.open(whatsappLink(c.telefone), "_blank")}><MessageCircle className="h-4 w-4 mr-2"/>Abrir WhatsApp</DropdownMenuItem>
                            
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-red-400 focus:text-red-400" onClick={() => remove(c.id)}><Trash2 className="h-4 w-4 mr-2"/>Excluir</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {pageItems.length === 0 && (
                <TableRow><TableCell colSpan={colunasVisiveis + (selectionMode ? 3 : 2)} className="text-center text-muted-foreground py-10">
                  <div>Nenhum cliente encontrado em Clientes Ativos.</div>
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <PaginationControls
          total={totalFiltered}
          loaded={loaded}
          pageSize={effectivePageSize}
          page={safePage}
          onPageSizeChange={(v) => { setPageSize(v); setPage(1); }}
          onPageChange={setPage}
          onLoadMore={() => setLoadedCount((n) => Math.min(n + LOAD_STEP, totalFiltered))}
          label="clientes"
        />
      </Card>

      <ImportReviewDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        rows={importRows}
        mapping={importMapping}
        unmapped={importUnmapped}
        servidores={(servidores as any[]).map((s) => ({ id: s.id, nome: s.nome }))}
        loading={importLoading}
        importing={importing}
        progress={importProgress}
        onConfirm={confirmImport}
      />

      <Dialog open={!!deleteAllProgress}>
        <DialogContent className="sm:max-w-md" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Excluindo todos os clientes</DialogTitle>
            <DialogDescription>
              Excluindo em lotes de 20. Não feche esta janela.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Progress value={deleteAllProgress?.display ?? 0} />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{deleteAllProgress?.done ?? 0} de {deleteAllProgress?.total ?? 0}</span>
              <span className="font-medium">{deleteAllProgress?.display ?? 0}%</span>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!updateProgress}>
        <DialogContent className="sm:max-w-md" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Atualizando clientes</DialogTitle>
            <DialogDescription>
              Comparando com a planilha e atualizando apenas dados divergentes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Progress value={updateProgress ? Math.floor((updateProgress.done / Math.max(1, updateProgress.total)) * 100) : 0} />
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{updateProgress?.done ?? 0} de {updateProgress?.total ?? 0}</span>
              <span>Atualizados: <b className="text-foreground">{updateProgress?.updated ?? 0}</b> · Sem mudanças: {updateProgress?.skipped ?? 0} · Não encontrados: {updateProgress?.notFound ?? 0}</span>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {open && (
        <ClienteDialog
          open={open}
          onOpenChange={(v) => {
            setOpen(v);
            if (!v) setEditing(null);
          }}
          editing={editing}
          servidores={servidores as any[]}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["clientes"] });
            qc.refetchQueries({ queryKey: ["clientes"] });
            setOpen(false);
            setEditing(null);
          }}
        />
      )}
      {renovOpen && renovCliente && (
        <AcrescentarDiasDialog
          open={renovOpen}
          onOpenChange={setRenovOpen}
          cliente={renovCliente}
          onSuccess={(clienteAtualizado) => {
            if (
              filtro === "vencidos" ||
              filtro === "vence_hoje" ||
              filtro === "vence_amanha" ||
              filtro === "vence_3dias" ||
              filtro === "vence_7dias"
            ) {
              setFiltro("todos");
            }
            if (clienteAtualizado?.nome) {
              setQ(clienteAtualizado.nome);
            }
            setPage(1);
          }}
        />
      )}
      {fichaOpen && fichaCliente && (
        <FichaClienteDialog
          open={fichaOpen}
          onOpenChange={setFichaOpen}
          cliente={fichaCliente}
          historico={historico}
        />
      )}
      {ativOpen && ativCliente && (
        <AtivacaoClienteDialog 
          open={ativOpen}
          onOpenChange={setAtivOpen}
          cliente={ativCliente} 
        />
      )}
    </div>
  );
}

function IconBtn({ children, title, onClick }: { children: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button title={title} onClick={onClick} className="h-7 w-7 rounded-md grid place-items-center hover:bg-accent">{children}</button>
  );
}

function CopyableCell({ value }: { value?: string | null }) {
  if (!value) return <>-</>;
  return (
    <div className="inline-flex items-center gap-1">
      <span>{value}</span>
      <button
        title="Copiar"
        onClick={() => { navigator.clipboard.writeText(value); toast.success("Copiado"); }}
        className="h-6 w-6 rounded-md grid place-items-center hover:bg-accent"
      >
        <Copy className="h-3 w-3" />
      </button>
    </div>
  );
}
