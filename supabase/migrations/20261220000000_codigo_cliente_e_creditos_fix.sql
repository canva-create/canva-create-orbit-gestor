-- Migração consolidada:
-- 1. Coluna codigo_cliente (6 caracteres alfanuméricos alternados: Letra-Número-Letra-Número-Letra-Número)
--    compartilhada entre todas as contas do mesmo cliente (telefone ou nome base sem conflito).
-- 2. Garante valores 'venda_revendedor' e 'transferencia' no enum credito_mov_tipo.
-- 3. Garante quantidade NUMERIC em creditos_movimentacoes e revendedores_movimentacoes.
-- 4. Atualiza creditos_saldos() para retornar NUMERIC (sem truncar créditos fracionários).

-- ============================================================================
-- 1. CÓDIGO ÚNICO DO CLIENTE (public.clientes.codigo_cliente)
-- ============================================================================

ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS codigo_cliente TEXT;

CREATE INDEX IF NOT EXISTS idx_clientes_codigo_cliente
  ON public.clientes (codigo_cliente);

-- Normaliza telefone para vinculação (apenas dígitos, remove DDI 55 quando >= 12 dígitos)
CREATE OR REPLACE FUNCTION public.normalizar_telefone_vinculo(p_tel TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_digits TEXT;
BEGIN
  v_digits := regexp_replace(COALESCE(p_tel, ''), '\D', '', 'g');
  IF length(v_digits) >= 12 AND left(v_digits, 2) = '55' THEN
    v_digits := substr(v_digits, 3);
  END IF;
  RETURN v_digits;
END;
$$;

-- Normaliza nome base do cliente (remove acentos, sufixos ordinais como "2°", "2º", "conta 2", "(cópia)")
CREATE OR REPLACE FUNCTION public.normalizar_nome_base_cliente(p_nome TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT;
BEGIN
  v := lower(btrim(COALESCE(p_nome, '')));
  -- Remove acentos comuns em PT-BR
  v := translate(
    v,
    'áàãâäéèêëíìîïóòõôöúùûüçñýÿ',
    'aaaaaeeeeiiiiooooouuuucnyy'
  );
  -- Remove "(cópia)" / "(copia)" no final
  v := regexp_replace(v, '\s*\(copia\)\s*$', '', 'i');
  -- Remove sufixos como "conta 2", "tela 2", "2°", "2º", "2ª"
  v := regexp_replace(v, '\s*[-–—]?\s*\(?(conta|tela|acesso|ponto|tv)\s*\d+\)?\s*$', '', 'i');
  v := regexp_replace(v, '\s+\d+\s*[°ºª]\s*$', '', 'i');
  v := regexp_replace(v, '\s*\(\s*\d+\s*\)\s*$', '', 'i');
  v := regexp_replace(v, '\s+', ' ', 'g');
  RETURN btrim(v);
END;
$$;

-- Gera um código único de 6 caracteres alternados: Letra maiúscula + Número (ex.: A1B2C3)
CREATE OR REPLACE FUNCTION public.gerar_codigo_cliente_unico()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  v_letras TEXT := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_digitos TEXT := '0123456789';
  v_code TEXT;
  v_exists BOOLEAN;
  v_tries INTEGER := 0;
BEGIN
  LOOP
    v_tries := v_tries + 1;
    v_code :=
      substr(v_letras, 1 + floor(random() * 26)::INT, 1) ||
      substr(v_digitos, 1 + floor(random() * 10)::INT, 1) ||
      substr(v_letras, 1 + floor(random() * 26)::INT, 1) ||
      substr(v_digitos, 1 + floor(random() * 10)::INT, 1) ||
      substr(v_letras, 1 + floor(random() * 26)::INT, 1) ||
      substr(v_digitos, 1 + floor(random() * 10)::INT, 1);

    SELECT EXISTS (
      SELECT 1 FROM public.clientes WHERE codigo_cliente = v_code
    ) INTO v_exists;

    IF NOT v_exists THEN
      RETURN v_code;
    END IF;

    IF v_tries > 200 THEN
      RAISE EXCEPTION 'Não foi possível gerar codigo_cliente único após 200 tentativas';
    END IF;
  END LOOP;
END;
$$;

-- Backfill dos registros existentes agrupando contas do mesmo cliente
-- (inclui ativos e excluídos para manter o mesmo código caso restaurado)
DO $$
DECLARE
  v_grp RECORD;
  v_code TEXT;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _tmp_cli_groups (
    id UUID PRIMARY KEY,
    group_key TEXT NOT NULL,
    existing_code TEXT
  ) ON COMMIT DROP;

  TRUNCATE _tmp_cli_groups;

  WITH base AS (
    SELECT
      id,
      public.normalizar_telefone_vinculo(telefone) AS tel,
      public.normalizar_nome_base_cliente(nome) AS norm_base,
      NULLIF(upper(btrim(codigo_cliente)), '') AS cod
    FROM public.clientes
  ),
  phones_by_base AS (
    SELECT
      norm_base,
      COUNT(DISTINCT tel) AS tel_count,
      MIN(tel) AS only_tel
    FROM base
    WHERE length(tel) >= 8 AND length(norm_base) >= 2
    GROUP BY norm_base
  )
  INSERT INTO _tmp_cli_groups (id, group_key, existing_code)
  SELECT
    b.id,
    CASE
      WHEN length(b.tel) >= 8 THEN 'tel:' || b.tel
      WHEN length(b.norm_base) >= 2 AND p.tel_count = 1 THEN 'tel:' || p.only_tel
      WHEN length(b.norm_base) >= 2 THEN 'nome:' || b.norm_base
      ELSE 'id:' || b.id::TEXT
    END AS group_key,
    b.cod
  FROM base b
  LEFT JOIN phones_by_base p ON p.norm_base = b.norm_base;

  FOR v_grp IN
    SELECT
      group_key,
      MIN(existing_code) AS grp_code
    FROM _tmp_cli_groups
    GROUP BY group_key
    HAVING BOOL_OR(existing_code IS NULL)
  LOOP
    IF v_grp.grp_code IS NOT NULL THEN
      v_code := v_grp.grp_code;
    ELSE
      v_code := public.gerar_codigo_cliente_unico();
    END IF;

    UPDATE public.clientes c
    SET codigo_cliente = v_code
    FROM _tmp_cli_groups g
    WHERE c.id = g.id
      AND g.group_key = v_grp.group_key
      AND (c.codigo_cliente IS NULL OR btrim(c.codigo_cliente) = '');
  END LOOP;
END $$;

-- Trigger para herdar ou gerar codigo_cliente automaticamente em novos cadastros
CREATE OR REPLACE FUNCTION public.clientes_set_codigo_cliente()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_tel TEXT;
  v_norm_base TEXT;
  v_code TEXT;
  v_phone_count INT;
  v_only_tel TEXT;
BEGIN
  IF NEW.codigo_cliente IS NOT NULL AND btrim(NEW.codigo_cliente) <> '' THEN
    NEW.codigo_cliente := upper(btrim(NEW.codigo_cliente));
    RETURN NEW;
  END IF;

  v_tel := public.normalizar_telefone_vinculo(NEW.telefone);
  v_norm_base := public.normalizar_nome_base_cliente(NEW.nome);

  -- 1. Prioridade máxima: mesmo telefone (>= 8 dígitos)
  IF length(v_tel) >= 8 THEN
    SELECT c.codigo_cliente INTO v_code
    FROM public.clientes c
    WHERE c.codigo_cliente IS NOT NULL
      AND btrim(c.codigo_cliente) <> ''
      AND public.normalizar_telefone_vinculo(c.telefone) = v_tel
    ORDER BY c.created_at ASC
    LIMIT 1;
  END IF;

  -- 2. Sem telefone próprio: se o nome base mapeia para um único telefone, herda dele
  IF v_code IS NULL AND length(v_tel) < 8 AND length(v_norm_base) >= 2 THEN
    SELECT COUNT(DISTINCT public.normalizar_telefone_vinculo(c.telefone)),
           MIN(public.normalizar_telefone_vinculo(c.telefone))
      INTO v_phone_count, v_only_tel
    FROM public.clientes c
    WHERE length(public.normalizar_telefone_vinculo(c.telefone)) >= 8
      AND public.normalizar_nome_base_cliente(c.nome) = v_norm_base;

    IF v_phone_count = 1 AND v_only_tel IS NOT NULL THEN
      SELECT c.codigo_cliente INTO v_code
      FROM public.clientes c
      WHERE c.codigo_cliente IS NOT NULL
        AND btrim(c.codigo_cliente) <> ''
        AND public.normalizar_telefone_vinculo(c.telefone) = v_only_tel
      ORDER BY c.created_at ASC
      LIMIT 1;
    END IF;

    -- 3. Fallback: mesmo nome base sem telefone conflitante
    IF v_code IS NULL AND COALESCE(v_phone_count, 0) = 0 THEN
      SELECT c.codigo_cliente INTO v_code
      FROM public.clientes c
      WHERE c.codigo_cliente IS NOT NULL
        AND btrim(c.codigo_cliente) <> ''
        AND length(public.normalizar_telefone_vinculo(c.telefone)) < 8
        AND public.normalizar_nome_base_cliente(c.nome) = v_norm_base
      ORDER BY c.created_at ASC
      LIMIT 1;
    END IF;
  END IF;

  IF v_code IS NOT NULL THEN
    NEW.codigo_cliente := upper(btrim(v_code));
  ELSE
    NEW.codigo_cliente := public.gerar_codigo_cliente_unico();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clientes_set_codigo_cliente ON public.clientes;
CREATE TRIGGER trg_clientes_set_codigo_cliente
  BEFORE INSERT ON public.clientes
  FOR EACH ROW
  EXECUTE FUNCTION public.clientes_set_codigo_cliente();

-- ============================================================================
-- 2. GESTÃO DE CRÉDITOS (enum, precisão NUMERIC e creditos_saldos)
-- ============================================================================

ALTER TYPE public.credito_mov_tipo ADD VALUE IF NOT EXISTS 'transferencia';
ALTER TYPE public.credito_mov_tipo ADD VALUE IF NOT EXISTS 'venda_revendedor';

ALTER TABLE public.creditos_movimentacoes
  ALTER COLUMN quantidade TYPE NUMERIC;

ALTER TABLE public.revendedores_movimentacoes
  ALTER COLUMN quantidade TYPE NUMERIC;

-- Remove assinatura antiga (BIGINT) e recria retornando NUMERIC (preserva frações como 0.5)
DROP FUNCTION IF EXISTS public.creditos_saldos();

CREATE FUNCTION public.creditos_saldos()
RETURNS TABLE(servidor_id UUID, saldo NUMERIC)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT servidor_id, COALESCE(SUM(quantidade), 0)::NUMERIC AS saldo
  FROM public.creditos_movimentacoes
  WHERE user_id = auth.uid()
  GROUP BY servidor_id;
$$;

GRANT EXECUTE ON FUNCTION public.creditos_saldos() TO authenticated;

-- ============================================================================
-- 3. CONSULTA DE DIAGNÓSTICO OPCIONAL (execute manualmente se quiser conferir P2 Brasil)
-- ============================================================================
-- SELECT s.id, s.nome, s.user_id AS srv_user_id,
--        COUNT(m.id) AS total_movs,
--        COALESCE(SUM(m.quantidade), 0) AS saldo_total_sem_filtro_user,
--        COUNT(DISTINCT m.user_id) AS usuarios_distintos_movs
-- FROM public.servidores s
-- LEFT JOIN public.creditos_movimentacoes m ON m.servidor_id = s.id
-- WHERE s.nome ILIKE '%P2%Brasil%' OR s.nome ILIKE '%P2%'
-- GROUP BY s.id, s.nome, s.user_id;
