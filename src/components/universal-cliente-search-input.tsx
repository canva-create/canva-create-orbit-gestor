import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Search, X } from "lucide-react";
import { fetchClientes } from "@/lib/queries";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  diasParaVencer,
  formatDateBR,
  getClienteDestino,
  isClienteAtivo,
  isClienteVencido,
  maskPhoneBR,
  matchesClienteSearch,
  statusMeta,
  type ClienteDestino,
} from "@/lib/iptv";
import { getClientCredentials } from "@/lib/comprovante-vencimento-generator";
import { cn } from "@/lib/utils";

const MAX_DROPDOWN_RESULTS = 25;

export function useUniversalClienteSearch(query: string, excluidosProp?: any[]) {
  const qc = useQueryClient();
  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes"],
    queryFn: fetchClientes,
  });

  const excluidosCached = excluidosProp ?? qc.getQueryData<any[]>(["clientes-excluidos"]) ?? [];

  return useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        allMatches: [] as Array<{ cliente: any; destino: ClienteDestino }>,
        ativosCount: 0,
        vencidosCount: 0,
        excluidosCount: 0,
      };
    }

    const seen = new Set<string>();
    const combined: any[] = [];
    for (const c of clientes as any[]) {
      if (c?.id && !seen.has(c.id)) {
        seen.add(c.id);
        combined.push(c);
      }
    }
    for (const c of excluidosCached as any[]) {
      if (c?.id && !seen.has(c.id)) {
        seen.add(c.id);
        combined.push(c);
      }
    }

    const matched = combined
      .filter((c) => matchesClienteSearch(c, trimmed))
      .map((cliente) => ({
        cliente,
        destino: getClienteDestino(cliente),
      }));

    let ativosCount = 0;
    let vencidosCount = 0;
    let excluidosCount = 0;

    for (const item of matched) {
      if (item.cliente.deleted_at) excluidosCount++;
      else if (isClienteVencido(item.cliente)) vencidosCount++;
      else ativosCount++;
    }

    matched.sort((a, b) => {
      // Não excluídos primeiro; dentro disso, ordena alfabeticamente
      const aDel = a.cliente.deleted_at ? 1 : 0;
      const bDel = b.cliente.deleted_at ? 1 : 0;
      if (aDel !== bDel) return aDel - bDel;
      return String(a.cliente.nome ?? "").localeCompare(String(b.cliente.nome ?? ""), "pt-BR", {
        sensitivity: "base",
      });
    });

    return { allMatches: matched, ativosCount, vencidosCount, excluidosCount };
  }, [clientes, excluidosCached, query]);
}

export function navigateToClienteDestino(
  navigate: ReturnType<typeof useNavigate>,
  cliente: any,
  destino: ClienteDestino
) {
  if (destino.to === "/vencidos") {
    navigate({
      to: "/vencidos",
      search: {
        q: cliente.nome ?? "",
        clienteId: cliente.id ?? "",
        tab: destino.subTab ?? "vencidos",
        atraso: "todos",
      } as any,
    });
  } else {
    navigate({
      to: "/clientes",
      search: {
        q: cliente.nome ?? "",
        clienteId: cliente.id ?? "",
        filtro: destino.filtro ?? "todos",
      } as any,
    });
  }
}

type UniversalClienteSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  currentArea: "clientes" | "vencidos";
  currentSubTab?: "vencidos" | "excluidos";
  excluidos?: any[];
  onSelectLocal?: (cliente: any, destino: ClienteDestino) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
};

export function UniversalClienteSearchInput({
  value,
  onChange,
  currentArea,
  currentSubTab,
  excluidos,
  onSelectLocal,
  placeholder = "Pesquisa universal (Ativos e Vencidos): nome, telefone, MAC, device, app...",
  className,
  inputClassName,
}: UniversalClienteSearchInputProps) {
  const navigate = useNavigate();
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const { allMatches, ativosCount, vencidosCount, excluidosCount } = useUniversalClienteSearch(
    value,
    excluidos
  );

  const visibleMatches = useMemo(
    () => allMatches.slice(0, MAX_DROPDOWN_RESULTS),
    [allMatches]
  );

  const isDropdownOpen = open && value.trim().length > 0;

  useEffect(() => {
    setActiveIndex(-1);
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function handleSelect(cliente: any, destino: ClienteDestino) {
    setOpen(false);
    setActiveIndex(-1);

    const sameRoute = destino.area === currentArea;
    if (sameRoute && onSelectLocal) {
      onSelectLocal(cliente, destino);
      return;
    }
    navigateToClienteDestino(navigate, cliente, destino);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;

    if (e.key === "Escape") {
      if (isDropdownOpen) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }

    if (!isDropdownOpen || visibleMatches.length === 0) {
      if (e.key === "ArrowDown" && value.trim().length > 0) {
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleMatches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleMatches.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && visibleMatches[activeIndex]) {
      e.preventDefault();
      const item = visibleMatches[activeIndex];
      handleSelect(item.cliente, item.destino);
    }
  }

  function isCurrentTabItem(destino: ClienteDestino): boolean {
    if (destino.area !== currentArea) return false;
    if (currentArea === "vencidos" && currentSubTab && destino.subTab) {
      return destino.subTab === currentSubTab;
    }
    return true;
  }

  return (
    <search ref={containerRef} className={cn("relative", className)}>
      <label htmlFor={inputId} className="sr-only">
        Pesquisar clientes em Ativos e Vencidos
      </label>
      <Search
        aria-hidden="true"
        className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
      />
      <Input
        id={inputId}
        type="search"
        value={value}
        onFocus={() => {
          if (value.trim().length > 0) setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(e.target.value.trim().length > 0);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
        aria-expanded={isDropdownOpen}
        aria-controls={listboxId}
        aria-autocomplete="list"
        className={cn("pl-9 pr-8 [&::-webkit-search-cancel-button]:hidden", inputClassName)}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            setOpen(false);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full hover:bg-muted text-muted-foreground flex items-center justify-center transition-colors"
          aria-label="Limpar pesquisa"
          title="Limpar pesquisa"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {isDropdownOpen && (
        <div
          id={listboxId}
          role="region"
          aria-label="Resultados da pesquisa universal"
          className="absolute z-50 left-0 right-0 mt-1.5 rounded-xl border bg-popover/95 backdrop-blur-md shadow-2xl max-h-[65vh] sm:max-h-[26rem] overflow-y-auto divide-y divide-border/60"
        >
          <div className="px-3 py-1.5 text-[11px] font-semibold text-muted-foreground bg-muted/90 sticky top-0 z-10 backdrop-blur-md flex items-center justify-between gap-2 flex-wrap">
            <span>
              Pesquisa universal:{" "}
              <strong className="text-emerald-400">{ativosCount} ativo(s)</strong> ·{" "}
              <strong className="text-red-400">{vencidosCount} vencido(s)</strong>
              {excluidosCount > 0 && (
                <>
                  {" "}
                  · <strong className="text-orange-400">{excluidosCount} excluído(s)</strong>
                </>
              )}
            </span>
            {allMatches.length > MAX_DROPDOWN_RESULTS && (
              <span className="text-[10px] text-muted-foreground">
                Mostrando {MAX_DROPDOWN_RESULTS} de {allMatches.length}
              </span>
            )}
          </div>

          {visibleMatches.length === 0 ? (
            <div className="px-4 py-4 text-sm text-muted-foreground text-center">
              Nenhum cliente encontrado em Ativos ou Vencidos.
            </div>
          ) : (
            <ul className="divide-y divide-border/50">
              {visibleMatches.map(({ cliente: c, destino }, idx) => {
                const dias = diasParaVencer(c.data_vencimento);
                const creds = getClientCredentials(c);
                const naAbaAtual = isCurrentTabItem(destino);
                const stBadge = c.deleted_at
                  ? { label: "EXCLUÍDO", color: "bg-orange-500/20 text-orange-400 border-orange-500/40" }
                  : isClienteVencido(c)
                  ? { label: "VENCIDO", color: "bg-red-500/20 text-red-400 border-red-500/40" }
                  : isClienteAtivo(c)
                  ? { label: "ATIVO", color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" }
                  : statusMeta(c.status);

                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(c, destino)}
                      className={cn(
                        "w-full text-left px-3.5 py-2.5 hover:bg-accent/80 transition-colors flex items-center justify-between gap-3 cursor-pointer",
                        activeIndex === idx && "bg-accent"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-sm text-foreground truncate">
                            {c.nome}
                          </span>
                          <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", stBadge.color)}>
                            {stBadge.label}
                          </Badge>
                          <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", destino.badgeClass)}>
                            {naAbaAtual ? `${destino.label} (aba atual)` : destino.label}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted-foreground flex items-center flex-wrap gap-x-2.5 gap-y-0.5">
                          {c.telefone && (
                            <span className="text-emerald-400 font-medium">
                              📞 {maskPhoneBR(c.telefone)}
                            </span>
                          )}
                          {c.servidor?.nome && <span>🖥️ {c.servidor.nome}</span>}
                          {c.aplicativo && <span className="text-cyan-400">📺 {c.aplicativo}</span>}
                          {c.data_vencimento && (
                            <span
                              className={cn(
                                "font-medium",
                                dias !== null && dias < 0 ? "text-red-400" : "text-foreground/90"
                              )}
                            >
                              📅 {formatDateBR(c.data_vencimento)}
                              {dias !== null && ` (${dias >= 0 ? `+${dias}` : dias}d)`}
                            </span>
                          )}
                          {creds.mac && <span className="font-mono text-[11px]">🔗 {creds.mac}</span>}
                          {creds.usuario && <span className="font-mono text-[11px]">👤 {creds.usuario}</span>}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary shrink-0">
                        <span className="hidden sm:inline">{naAbaAtual ? "Localizar" : "Ir para aba"}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </search>
  );
}

export function UniversalCrossTabEmptyHint({
  query,
  currentArea,
  currentSubTab,
  excluidos,
  onSelectLocal,
}: {
  query: string;
  currentArea: "clientes" | "vencidos";
  currentSubTab?: "vencidos" | "excluidos";
  excluidos?: any[];
  onSelectLocal?: (cliente: any, destino: ClienteDestino) => void;
}) {
  const navigate = useNavigate();
  const { allMatches } = useUniversalClienteSearch(query, excluidos);

  const otherTabMatches = useMemo(
    () =>
      allMatches.filter(({ destino }) => {
        if (destino.area !== currentArea) return true;
        if (currentArea === "vencidos" && currentSubTab && destino.subTab) {
          return destino.subTab !== currentSubTab;
        }
        return false;
      }),
    [allMatches, currentArea, currentSubTab]
  );

  if (!query.trim() || otherTabMatches.length === 0) return null;

  return (
    <div className="mt-3 max-w-xl mx-auto text-left rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
      <div className="text-xs font-semibold text-foreground">
        Encontrado(s) {otherTabMatches.length} cliente(s) correspondente(s) em outra aba:
      </div>
      <div className="space-y-1.5">
        {otherTabMatches.slice(0, 6).map(({ cliente: c, destino }) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              if (destino.area === currentArea && onSelectLocal) {
                onSelectLocal(c, destino);
              } else {
                navigateToClienteDestino(navigate, c, destino);
              }
            }}
            className="w-full text-left px-3 py-2 rounded-md border border-border/60 bg-background/80 hover:bg-accent transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-xs text-foreground truncate">{c.nome}</span>
                <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", destino.badgeClass)}>
                  {destino.label}
                </Badge>
              </div>
              <div className="text-[11px] text-muted-foreground flex items-center flex-wrap gap-2 mt-0.5">
                {c.telefone && <span>📞 {maskPhoneBR(c.telefone)}</span>}
                {c.data_vencimento && <span>📅 {formatDateBR(c.data_vencimento)}</span>}
                {c.servidor?.nome && <span>🖥️ {c.servidor.nome}</span>}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary shrink-0">
              Abrir <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
