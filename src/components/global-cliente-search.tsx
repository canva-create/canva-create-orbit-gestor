import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { fetchClientes, fetchRevendedores, fetchAtivacoesApps } from "@/lib/queries";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Search,
  ArrowRight,
  User,
  Phone,
  Server,
  DollarSign,
  History,
  MessageCircle,
  ClipboardCopy,
  MoreHorizontal,
  Copy,
  Hash,
  KeyRound,
  Download,
  Tv,
  X,
} from "lucide-react";
import { compareComSelecionadoPrimeiro, currencyBRL, diasParaVencer, formatDateBR, formatDateTimeBR, getClienteDestino, maskPhoneBR, matchesClienteSearch, statusMeta, whatsappLink } from "@/lib/iptv";
import { navigateToClienteDestino } from "@/components/universal-cliente-search-input";
import {
  ClienteSearchResultRow,
  ClienteValidadeBanner,
  SEARCH_ROW_HOVER_CLASS,
  copiarCampoCliente,
  copiarComprovanteCliente,
  useViewportBalloonLayout,
} from "@/components/cliente-search-result-row";
import { AcrescentarDiasDialog } from "@/components/acrescentar-dias-dialog";
import { toast } from "sonner";
import {
  copyComprovanteVencimentoImageToClipboard,
  exportComprovanteVencimentoPNG,
  encontrarContasVinculadas,
  getClientCredentials,
  montarTextoCredenciais,
} from "@/lib/comprovante-vencimento-generator";

function normalizeText(s: any): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

async function searchGlobal(term: string) {
  const clean = term.trim().replace(/[,()]/g, " ");
  if (!clean || clean.length < 2) {
    return { clientes: [], revendedores: [], ativacoes: [] };
  }

  const tokens = clean.split(/\s+/).filter(Boolean);
  const searchToken = tokens[0] || clean;

  try {
    const [cliRes, revRes, ativRes] = await Promise.all([
      supabase
        .from("clientes")
        .select("id, nome, codigo_cliente, telefone, mac, device, aplicativo, data_vencimento, data_inicio, status, status_pagamento, valor_pago, observacao, servidor:servidores(id, nome)")
        .is("deleted_at", null)
        .or(`nome.ilike.%${searchToken}%,codigo_cliente.ilike.%${searchToken}%,telefone.ilike.%${searchToken}%,mac.ilike.%${searchToken}%,device.ilike.%${searchToken}%,aplicativo.ilike.%${searchToken}%,observacao.ilike.%${searchToken}%`)
        .limit(20),
      supabase
        .from("revendedores")
        .select("id, nome, telefone, login, creditos, valor_venda, status, status_pagamento, observacao, servidor:servidores(id, nome)")
        .or(`nome.ilike.%${searchToken}%,telefone.ilike.%${searchToken}%,login.ilike.%${searchToken}%,observacao.ilike.%${searchToken}%`)
        .limit(10),
      supabase
        .from("ativacoes_apps")
        .select("id, cliente_nome, device, mac, aplicativo, valor, dias_validade, ativado_em, expira_em, observacao, servidor:servidores(id, nome)")
        .or(`cliente_nome.ilike.%${searchToken}%,device.ilike.%${searchToken}%,mac.ilike.%${searchToken}%,aplicativo.ilike.%${searchToken}%,observacao.ilike.%${searchToken}%`)
        .limit(10),
    ]);

    return {
      clientes: cliRes.data ?? [],
      revendedores: revRes.data ?? [],
      ativacoes: ativRes.data ?? [],
    };
  } catch (err) {
    console.warn("Erro na busca remota do Supabase:", err);
    return { clientes: [], revendedores: [], ativacoes: [] };
  }
}

export function GlobalClienteSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [renovCliente, setRenovCliente] = useState<any | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);

  // Carrega ou reutiliza dados já em cache no aplicativo
  const { data: allClientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const { data: allRevendedores = [] } = useQuery({ queryKey: ["revendedores"], queryFn: fetchRevendedores });
  const { data: allAtivacoes = [] } = useQuery({ queryKey: ["ativacoes_apps"], queryFn: () => fetchAtivacoesApps() });

  const term = q.trim().toLowerCase();
  const { data: searchData } = useQuery({
    queryKey: ["busca_global_server", term],
    queryFn: () => searchGlobal(term),
    enabled: term.length >= 2,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const tokens = useMemo(() => {
    return normalizeText(q).split(/\s+/).filter(Boolean);
  }, [q]);

  // Busca em memória com remoção de acentos e multi-token
  const inMemoryClientes = useMemo(() => {
    if (tokens.length === 0) return [];
    return (allClientes as any[]).filter((c) => matchesClienteSearch(c, q));
  }, [allClientes, tokens, q]);

  const inMemoryRevendedores = useMemo(() => {
    if (tokens.length === 0) return [];
    return (allRevendedores as any[]).filter((r) => {
      const haystack = normalizeText(
        [r.nome, r.telefone, r.login, r.observacao, r.servidor?.nome]
          .filter(Boolean)
          .join(" "),
      );
      return tokens.every((t) => haystack.includes(t));
    }).slice(0, 8);
  }, [allRevendedores, tokens]);

  const inMemoryAtivacoes = useMemo(() => {
    if (tokens.length === 0) return [];
    return (allAtivacoes as any[]).filter((a) => {
      const haystack = normalizeText(
        [a.cliente_nome, a.device, a.mac, a.aplicativo, a.observacao, a.servidor?.nome]
          .filter(Boolean)
          .join(" "),
      );
      return tokens.every((t) => haystack.includes(t));
    }).slice(0, 8);
  }, [allAtivacoes, tokens]);

  // Combina resultados locais (instantâneos) com eventuais retornos do servidor e ordena por vencimento
  const results = useMemo(() => {
    const map = new Map<string, any>();
    inMemoryClientes.forEach((c) => map.set(c.id, c));
    (searchData?.clientes ?? []).forEach((c: any) => {
      if (!map.has(c.id)) {
        const haystack = normalizeText(
          [c.nome, c.codigo_cliente, c.telefone, c.mac, c.device, c.aplicativo, c.observacao, c.servidor?.nome]
            .filter(Boolean)
            .join(" "),
        );
        if (tokens.length === 0 || tokens.every((t) => haystack.includes(t))) {
          map.set(c.id, c);
        }
      }
    });
    return Array.from(map.values())
      .sort((a, b) => compareComSelecionadoPrimeiro(a, b, null, q))
      .slice(0, 50);
  }, [inMemoryClientes, searchData?.clientes, tokens]);

  const revResults = useMemo(() => {
    const map = new Map<string, any>();
    inMemoryRevendedores.forEach((r) => map.set(r.id, r));
    (searchData?.revendedores ?? []).forEach((r: any) => {
      if (!map.has(r.id)) {
        const haystack = normalizeText(
          [r.nome, r.telefone, r.login, r.observacao, r.servidor?.nome]
            .filter(Boolean)
            .join(" "),
        );
        if (tokens.length === 0 || tokens.every((t) => haystack.includes(t))) {
          map.set(r.id, r);
        }
      }
    });
    return Array.from(map.values());
  }, [inMemoryRevendedores, searchData?.revendedores, tokens]);

  const ativResults = useMemo(() => {
    const map = new Map<string, any>();
    inMemoryAtivacoes.forEach((a) => map.set(a.id, a));
    (searchData?.ativacoes ?? []).forEach((a: any) => {
      if (!map.has(a.id)) {
        const haystack = normalizeText(
          [a.cliente_nome, a.device, a.mac, a.aplicativo, a.observacao, a.servidor?.nome]
            .filter(Boolean)
            .join(" "),
        );
        if (tokens.length === 0 || tokens.every((t) => haystack.includes(t))) {
          map.set(a.id, a);
        }
      }
    });
    return Array.from(map.values());
  }, [inMemoryAtivacoes, searchData?.ativacoes, tokens]);

  const { data: hist = [] } = useQuery({
    queryKey: ["historico_cliente_dialog", selected?.id],
    queryFn: async () => {
      if (!selected?.id) return [];
      const { data, error } = await supabase
        .from("historico_renovacoes")
        .select("*, cliente:clientes(id, nome)")
        .eq("cliente_id", selected.id)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) return [];
      return data ?? [];
    },
    enabled: !!selected?.id,
    staleTime: 60_000,
  });

  function copiarTexto(v: any, msg: string) {
    const label = msg.replace(/ copiad[oa]!$/i, "");
    void copiarCampoCliente(v, label);
  }

  async function copiarComprovante(c: any, forceSingle = false) {
    await copiarComprovanteCliente(c, allClientes, forceSingle);
  }

  function copiarCredenciais(c: any) {
    void copiarCampoCliente(montarTextoCredenciais(c), "Credenciais");
  }

  async function handleCopiarImagemVencimento(c: any) {
    const contas = encontrarContasVinculadas(c, allClientes);
    const toastId = toast.loading(contas.length > 1 ? `Gerando comprovante PNG (${contas.length} contas)...` : "Gerando comprovante PNG...");
    try {
      const ok = await copyComprovanteVencimentoImageToClipboard(c, contas.length > 1 ? contas : undefined);
      if (ok) {
        toast.success(contas.length > 1 ? `Comprovante PNG Unificado copiado (${contas.length} contas)! Cole no WhatsApp com Ctrl + V.` : "Comprovante PNG copiado! Cole no WhatsApp com Ctrl + V.", { id: toastId });
      } else {
        toast.error("Seu navegador não suporta cópia direta de imagem. Use 'Gerar o PNG'.", { id: toastId });
      }
    } catch (err: any) {
      toast.error(err?.message || "Falha ao copiar imagem do comprovante", { id: toastId });
    }
  }

  async function handleGerarImagemVencimento(c: any) {
    const contas = encontrarContasVinculadas(c, allClientes);
    const toastId = toast.loading(contas.length > 1 ? `Gerando comprovante PNG (${contas.length} contas)...` : "Gerando comprovante PNG...");
    try {
      await exportComprovanteVencimentoPNG(c, contas.length > 1 ? contas : undefined);
      toast.success(contas.length > 1 ? `Comprovante PNG Unificado baixado (${contas.length} contas)!` : "Comprovante PNG baixado com sucesso!", { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || "Falha ao gerar comprovante PNG", { id: toastId });
    }
  }

  /**
   * Status efetivo do cliente
   */
  function statusEfetivo(c: any) {
    const dias = diasParaVencer(c.data_vencimento);
    if (c.status === "cancelado" || c.status === "suspenso" || c.status === "teste") return c.status;
    if (c.status === "vencido" || (dias !== null && dias < 0)) return "vencido";
    if (dias === null || dias >= 0) return "ativo";
    return c.status;
  }

  function localizacao(c: any) {
    const dest = getClienteDestino(c);
    return { label: dest.label, to: dest.to, destino: dest };
  }

  function irParaCliente(c: any) {
    const dest = getClienteDestino(c);
    navigateToClienteDestino(navigate, c, dest);
    setQ("");
    setOpen(false);
    setSelected(null);
  }

  const isDropdownOpen = open && q.trim().length > 0;
  const layout = useViewportBalloonLayout(searchContainerRef, isDropdownOpen);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchContainerRef.current?.contains(target)) return;
      if (balloonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const hasAnyResult = results.length > 0 || revResults.length > 0 || ativResults.length > 0;

  const balloon =
    isDropdownOpen && layout && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={balloonRef}
            role="region"
            aria-label="Resultados da pesquisa global"
            style={{
              position: "fixed",
              top: layout.top,
              left: layout.left,
              width: layout.width,
              maxHeight: layout.maxHeight,
            }}
            className="z-50 flex flex-col rounded-2xl border border-primary/25 bg-popover/98 backdrop-blur-xl shadow-2xl overflow-hidden"
          >
            <div className="px-3.5 py-2.5 text-xs bg-muted/90 border-b border-border/70 flex items-center justify-between gap-2 flex-wrap shrink-0">
              <span className="text-muted-foreground font-semibold">
                Resultados encontrados:{" "}
                <strong className="text-foreground">{results.length} cliente(s)</strong>
                {revResults.length > 0 && ` · ${revResults.length} revendedor(es)`}
                {ativResults.length > 0 && ` · ${ativResults.length} ativação(ões)`}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/70 hover:bg-accent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                aria-label="Fechar resultados da pesquisa"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Fechar</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border/60">
              {!hasAnyResult ? (
                <div className="px-4 py-8 text-sm text-muted-foreground text-center">
                  Nenhum cliente ou revendedor encontrado.
                </div>
              ) : (
                <>
                  {results.length > 0 && (
                    <div className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/80 sticky top-0 z-10 backdrop-blur-md flex items-center justify-between">
                      <span>Clientes ({results.length})</span>
                      <span className="text-[10px] lowercase text-muted-foreground/80 hidden sm:inline">
                        clique nos campos para copiar ou abra o cadastro
                      </span>
                    </div>
                  )}
                  {results.map((c) => {
                    const dest = getClienteDestino(c);
                    return (
                      <ClienteSearchResultRow
                        key={c.id}
                        cliente={c}
                        destino={dest}
                        allClientes={allClientes}
                        navigateLabel="Ir para aba"
                        onNavigate={() => irParaCliente(c)}
                        onRenovar={(cli) => {
                          setOpen(false);
                          setRenovCliente(cli);
                        }}
                      />
                    );
                  })}

                  {revResults.length > 0 && (
                    <div className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/80 sticky top-0 z-10 backdrop-blur-md">
                      Revendedores ({revResults.length})
                    </div>
                  )}
                  {revResults.map((r) => (
                    <Link
                      key={r.id}
                      to="/revendedores"
                      search={{ q: r.nome } as any}
                      onClick={() => {
                        setOpen(false);
                        setQ("");
                      }}
                      className={`w-full text-left p-2.5 sm:px-4 sm:py-2.5 flex items-center justify-between gap-3 ${SEARCH_ROW_HOVER_CLASS}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm truncate">{r.nome}</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Revendedor</Badge>
                          {r.status && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{String(r.status).toUpperCase()}</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                          {r.telefone ? <span>📞 {maskPhoneBR(r.telefone)}</span> : null}
                          {r.servidor?.nome ? <span>🖥️ {r.servidor.nome}</span> : null}
                          {r.login ? <span>👤 {r.login}</span> : null}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </Link>
                  ))}

                  {ativResults.length > 0 && (
                    <div className="px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/80 sticky top-0 z-10 backdrop-blur-md">
                      Ativações ({ativResults.length})
                    </div>
                  )}
                  {ativResults.map((a) => (
                    <Link
                      key={a.id}
                      to="/ativacoes"
                      search={{ q: a.cliente_nome || a.mac || a.device } as any}
                      onClick={() => {
                        setOpen(false);
                        setQ("");
                      }}
                      className={`w-full text-left p-2.5 sm:px-4 sm:py-2.5 flex items-center justify-between gap-3 ${SEARCH_ROW_HOVER_CLASS}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm truncate">{a.cliente_nome || a.device || a.mac}</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">Ativação</Badge>
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                          {a.aplicativo ? <span>📱 {a.aplicativo}</span> : null}
                          {a.servidor?.nome ? <span>🖥️ {a.servidor.nome}</span> : null}
                          <span>Validade {a.dias_validade}d</span>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </Link>
                  ))}
                </>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <Card className="p-3 sm:p-4 shadow-sm border-border/80">
      <div className="flex items-center gap-2 mb-2.5 sm:mb-3">
        <Search className="h-4 w-4 text-primary shrink-0" />
        <h3 className="font-semibold text-sm sm:text-base">Pesquisar cliente em todas as abas</h3>
      </div>
      <div ref={searchContainerRef} className="relative">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <Input
          type="search"
          placeholder="Buscar por nome, código, telefone, MAC, aparelho..."
          value={q}
          onFocus={() => {
            if (q.trim().length > 0) setOpen(true);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(e.target.value.trim().length > 0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="pl-9 pr-9 text-sm h-10 rounded-lg [&::-webkit-search-cancel-button]:hidden"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setOpen(false);
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full hover:bg-muted text-muted-foreground flex items-center justify-center transition-colors"
            title="Limpar pesquisa"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {balloon}
      </div>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-4xl max-h-[92vh] p-4 sm:p-6 overflow-y-auto w-[96vw] rounded-2xl">
          {selected && (() => {
            const st = statusMeta(statusEfetivo(selected));
            const loc = localizacao(selected);
            const creds = getClientCredentials(selected);
            const contasVinculadas = encontrarContasVinculadas(selected, allClientes, true);
            const isMulti = contasVinculadas.length > 1;

            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base sm:text-lg flex-wrap">
                    <User className="h-5 w-5 text-primary shrink-0" />
                    <span>{selected.nome}</span>
                    <button
                      type="button"
                      onClick={() => copiarTexto(selected.nome, "Nome copiado!")}
                      title="Copiar nome do cliente"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/60 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </DialogTitle>
                  <DialogDescription className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={st.color}>{st.label}</Badge>
                    {isMulti && (
                      <Badge className="bg-purple-500/15 border border-purple-500/30 text-purple-400 font-semibold">
                        {contasVinculadas.length} Contas Vinculadas
                      </Badge>
                    )}
                    <Badge variant="secondary">Localizado em: {loc.label}</Badge>
                  </DialogDescription>
                </DialogHeader>

                <ClienteValidadeBanner cliente={selected} variant="hero" />

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-sm">
                  {selected.codigo_cliente && (
                    <Info icon={Hash} label="Código do cliente" value={String(selected.codigo_cliente).toUpperCase()} copyValue={String(selected.codigo_cliente).toUpperCase()} />
                  )}
                  <Info icon={Phone} label="Telefone" value={selected.telefone ? maskPhoneBR(selected.telefone) : "-"} copyValue={selected.telefone} />
                  <Info icon={Server} label="Servidor" value={selected.servidor?.nome || "-"} copyValue={selected.servidor?.nome} />
                  <Info icon={Tv} label="Aplicativo" value={selected.aplicativo || "-"} copyValue={selected.aplicativo} />
                  <Info icon={DollarSign} label="Valor pago" value={currencyBRL(selected.valor_pago)} />
                  <Info icon={DollarSign} label="Custo" value={currencyBRL(selected.servidor?.custo_mensal ?? selected.custo_snapshot ?? 0)} />
                  <Info label="Pagamento" value={selected.status_pagamento === "pago" ? "Pago" : "Devendo"} />
                  <Info label="MAC" value={creds.mac || selected.mac || "-"} copyValue={creds.mac || selected.mac} />
                  <Info label="Device" value={creds.device || selected.device || "-"} copyValue={creds.device || selected.device} />
                  {creds.usuario && <Info label="Usuário" value={creds.usuario} copyValue={creds.usuario} />}
                  {creds.senha && <Info label="Senha" value={creds.senha} copyValue={creds.senha} />}
                </div>

                {selected.observacao && (
                  <div className="text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Observação</span>
                      <button
                        type="button"
                        onClick={() => copiarTexto(selected.observacao, "Observação copiada!")}
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                      >
                        <Copy className="h-3 w-3" /> Copiar
                      </button>
                    </div>
                    <div className="rounded-md border p-2 whitespace-pre-wrap">{selected.observacao}</div>
                  </div>
                )}

                <div className="mt-2">
                  <div className="flex items-center gap-2 mb-2">
                    <History className="h-4 w-4 text-primary" />
                    <h4 className="font-semibold text-sm">Histórico de renovações ({hist.length})</h4>
                  </div>
                  {hist.length === 0 ? (
                    <div className="text-sm text-muted-foreground">Sem renovações registradas.</div>
                  ) : (
                    <div className="rounded-md border divide-y max-h-56 overflow-auto">
                      {hist.map((h: any) => (
                        <div key={h.id} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium">{formatDateTimeBR(h.created_at)} · +{h.dias_adicionados} dias</div>
                            <div className="text-muted-foreground">
                              {formatDateBR(h.vencimento_anterior)} → {formatDateBR(h.vencimento_novo)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-emerald-400">{currencyBRL(h.valor_recebido)}</div>
                            <div className="text-muted-foreground">Lucro {currencyBRL(h.lucro)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button size="sm" className="flex-1 bg-primary min-w-[120px]" onClick={() => irParaCliente(selected)}>
                    <ArrowRight className="h-4 w-4 mr-1" /> Ir para cliente
                  </Button>
                  <Button size="sm" variant="outline" className="flex-1 min-w-[130px]" onClick={() => copiarComprovante(selected, true)}>
                    <ClipboardCopy className="h-4 w-4 mr-1 text-emerald-400" />
                    {isMulti ? "Copiar Individual" : "Copiar Comprovante"}
                  </Button>
                  {isMulti && (
                    <Button size="sm" variant="outline" className="flex-1 min-w-[140px] border-purple-500/40 text-purple-400 hover:bg-purple-500/10" onClick={() => copiarComprovante(selected, false)}>
                      <ClipboardCopy className="h-4 w-4 mr-1 text-purple-400" />
                      Copiar Coletivo ({contasVinculadas.length})
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline" className="px-3">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60">
                      <DropdownMenuLabel>Ações do cliente</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {selected.telefone && (
                        <DropdownMenuItem onClick={() => window.open(whatsappLink(selected.telefone), "_blank")}>
                          <MessageCircle className="h-4 w-4 mr-2 text-emerald-400" /> Abrir WhatsApp
                        </DropdownMenuItem>
                      )}
                      {isMulti ? (
                        <>
                          <DropdownMenuItem onClick={() => copiarComprovante(selected, false)} className="font-semibold text-purple-400">
                            <ClipboardCopy className="h-4 w-4 mr-2 text-purple-400" />
                            Copiar Coletivo ({contasVinculadas.length} contas)
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => copiarComprovante(selected, true)}>
                            <ClipboardCopy className="h-4 w-4 mr-2 text-emerald-400" />
                            Copiar Individual
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleGerarImagemVencimento(selected)}>
                            <Download className="h-4 w-4 mr-2 text-cyan-400" />
                            Gerar PNG Coletivo ({contasVinculadas.length} contas)
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleCopiarImagemVencimento(selected)}>
                            <Copy className="h-4 w-4 mr-2 text-cyan-400" />
                            Copiar PNG Coletivo ({contasVinculadas.length} contas)
                          </DropdownMenuItem>
                        </>
                      ) : (
                        <>
                          <DropdownMenuItem onClick={() => copiarComprovante(selected, true)}>
                            <ClipboardCopy className="h-4 w-4 mr-2 text-emerald-400" />
                            Copiar Comprovante (Texto)
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleGerarImagemVencimento(selected)}>
                            <Download className="h-4 w-4 mr-2 text-cyan-400" />
                            Gerar o PNG
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleCopiarImagemVencimento(selected)}>
                            <Copy className="h-4 w-4 mr-2 text-cyan-400" />
                            Copiar o PNG
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => copiarTexto(selected.nome, "Nome copiado!")}>
                        <User className="h-4 w-4 mr-2" /> Copiar nome
                      </DropdownMenuItem>
                      {selected.telefone && (
                        <DropdownMenuItem onClick={() => copiarTexto(String(selected.telefone).replace(/\D/g, ""), "Telefone copiado!")}>
                          <Phone className="h-4 w-4 mr-2" /> Copiar telefone
                        </DropdownMenuItem>
                      )}
                      {selected.mac && (
                        <DropdownMenuItem onClick={() => copiarTexto(selected.mac, "MAC copiado!")}>
                          <Copy className="h-4 w-4 mr-2" /> Copiar MAC
                        </DropdownMenuItem>
                      )}
                      {selected.device && (
                        <DropdownMenuItem onClick={() => copiarTexto(selected.device, "Device copiado!")}>
                          <Copy className="h-4 w-4 mr-2" /> Copiar Device
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => copiarCredenciais(selected)}>
                        <KeyRound className="h-4 w-4 mr-2" /> Copiar credenciais
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
      <AcrescentarDiasDialog
        open={!!renovCliente}
        onOpenChange={(v) => {
          if (!v) setRenovCliente(null);
        }}
        cliente={renovCliente}
      />
    </Card>
  );
}

function Info({ icon: Icon, label, value, copyValue }: { icon?: any; label: string; value: string; copyValue?: string | null }) {
  const canCopy = Boolean((copyValue ?? (value !== "-" ? value : ""))?.trim());
  return (
    <div className="rounded-md border p-2 flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground flex items-center gap-1">
          {Icon && <Icon className="h-3 w-3" />} {label}
        </div>
        <div className="text-sm font-medium mt-0.5 break-words">{value}</div>
      </div>
      {canCopy && (
        <button
          type="button"
          onClick={() => void copiarCampoCliente(copyValue ?? value, label)}
          title={`Copiar ${label}`}
          className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
        >
          <Copy className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}