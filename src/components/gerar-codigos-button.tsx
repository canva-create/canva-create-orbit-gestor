import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Hash, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { atribuirCodigosEmLote, normalizarCodigoCliente } from "@/lib/codigo-cliente";
import { confirmDialog } from "@/lib/confirm";
import { toast } from "sonner";

/**
 * Botão discreto para gerar códigos únicos aleatórios (6 caracteres alternados:
 * Letra maiúscula + Número) para todos os clientes que ainda estão sem código,
 * preservando códigos já existentes e compartilhando o mesmo código entre contas
 * vinculadas ao mesmo cliente (mesmo telefone ou nome base semelhante).
 */
export function GerarCodigosButton({
  clientes,
  excluidos = [],
}: {
  clientes: any[];
  excluidos?: any[];
}) {
  const qc = useQueryClient();
  const [running, setRunning] = useState(false);

  const { semCodigo, comCodigo } = useMemo(() => {
    const seen = new Set<string>();
    const sem: any[] = [];
    const com: any[] = [];
    for (const c of [...clientes, ...excluidos]) {
      if (!c?.id || seen.has(c.id)) continue;
      seen.add(c.id);
      if (normalizarCodigoCliente(c.codigo_cliente)) com.push(c);
      else sem.push(c);
    }
    return { semCodigo: sem, comCodigo: com };
  }, [clientes, excluidos]);

  if (semCodigo.length === 0) return null;

  async function gerarEmLote() {
    const ok = await confirmDialog({
      title: `Gerar códigos para ${semCodigo.length} cliente(s)?`,
      description:
        "Será gerado um código único aleatório de 6 caracteres (letras maiúsculas e números alternados) para cada cliente sem código. Contas do mesmo cliente (mesmo telefone ou nome semelhante) receberão o mesmo código.",
      confirmText: "Gerar códigos",
    });
    if (!ok) return;

    setRunning(true);
    try {
      const codigos = atribuirCodigosEmLote(
        semCodigo.map((c) => ({
          id: c.id,
          nome: c.nome,
          telefone: c.telefone,
          codigo_cliente: c.codigo_cliente,
        })),
        comCodigo
      );

      const BATCH = 20;
      let atualizados = 0;
      let falhas = 0;
      let colunaAusente = false;

      for (let i = 0; i < semCodigo.length; i += BATCH) {
        const chunk = semCodigo.slice(i, i + BATCH);
        const results = await Promise.all(
          chunk.map((c, j) =>
            supabase
              .from("clientes")
              .update({ codigo_cliente: codigos[i + j] })
              .eq("id", c.id)
          )
        );
        for (const r of results) {
          if (r.error) {
            if (r.error.code === "PGRST204" || /codigo_cliente/i.test(r.error.message || "")) {
              colunaAusente = true;
              break;
            }
            falhas++;
          } else {
            atualizados++;
          }
        }
        if (colunaAusente) break;
      }

      if (colunaAusente) {
        toast.error(
          "A coluna codigo_cliente ainda não existe no Supabase. Execute a migração SQL antes de gerar os códigos."
        );
        return;
      }

      if (falhas > 0) {
        toast.warning(`${atualizados} código(s) gerado(s), ${falhas} falha(s).`);
      } else {
        toast.success(`Códigos gerados com sucesso para ${atualizados} cliente(s)!`);
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["clientes"] }),
        qc.invalidateQueries({ queryKey: ["clientes-excluidos"] }),
        qc.invalidateQueries({ queryKey: ["clientes_excluidos"] }),
      ]);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao gerar códigos de clientes.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={running}
      onClick={() => void gerarEmLote()}
      title="Gerar código único aleatório de 6 caracteres para clientes sem código"
    >
      {running ? (
        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
      ) : (
        <Hash className="h-4 w-4 mr-1 text-primary" />
      )}
      Gerar códigos ({semCodigo.length})
    </Button>
  );
}
