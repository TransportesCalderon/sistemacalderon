-- Migración 448 · Fondos de choferes: reabrir un período que se cerró con saldo en dos monedas
-- No cambia web.version_base. Necesita la 446 (ya corrida).
--
-- Problema (09/12/2026): al reabrir noviembre de un chofer con saldo en ARS y en CLP salía
-- «El fondo del chofer se maneja desde Administración › Fondos de choferes o desde Mis gastos».
-- Causa: el cierre guarda un renglón por moneda, y el permiso interno para tocar el fondo vale para un solo renglón.
-- fin.fn_reabrir_fondo anulaba los dos renglones de una vez: el primero pasaba y el segundo se rechazaba.
-- Con una sola moneda funcionaba, por eso no se había visto.
--
-- Qué cambia: fin.fn_reabrir_fondo anula los cierres de a uno. Las reglas no cambian (solo el último período cerrado,
-- con motivo, y si la liquidación no está aprobada ni pagada).
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: «migración 448 aplicada | reabre_con_dos_monedas = true».

BEGIN;

DO $do$
DECLARE v text; k integer; par text[];
    cambios constant text[] := ARRAY[
        $a$    PERFORM set_config('fin.fondo_fn', '1', true);$a$,
        $n$    -- Migración 448: un cierre por moneda, y el permiso vale para un renglón: se anulan de a uno$n$,
        $a$    UPDATE fin.movimiento_fondo_chofer SET estado = 'anulado', motivo = btrim(p_motivo)$a$,
        $n$    DECLARE v_cierre bigint; BEGIN FOR v_cierre IN SELECT c.id FROM fin.movimiento_fondo_chofer c$n$,
        $a$     WHERE chofer_id = p_chofer AND periodo = v_per AND tipo = 'cierre' AND estado = 'registrado' AND eliminado_en IS NULL;$a$,
        $n$     WHERE c.chofer_id = p_chofer AND c.periodo = v_per AND c.tipo = 'cierre' AND c.estado = 'registrado' AND c.eliminado_en IS NULL ORDER BY c.id LOOP PERFORM set_config('fin.fondo_fn', '1', true); UPDATE fin.movimiento_fondo_chofer SET estado = 'anulado', motivo = btrim(p_motivo) WHERE id = v_cierre; END LOOP; END;$n$];
BEGIN
    IF to_regprocedure('fin.fn_reabrir_fondo(bigint,date,text)') IS NULL THEN
        RAISE EXCEPTION 'Falta fin.fn_reabrir_fondo: avisar antes de seguir';
    END IF;
    v := replace(pg_get_functiondef('fin.fn_reabrir_fondo(bigint,date,text)'::regprocedure), E'\r', '');
    IF position('Migración 448' IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN
                RAISE EXCEPTION 'Migración 448: fin.fn_reabrir_fondo no es la que esperaba (cambio % de 3: «%»): avisar antes de seguir', k, left(btrim(par[1]), 60);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 448 aplicada' AS resultado,
       position('WHERE id = v_cierre' IN pg_get_functiondef('fin.fn_reabrir_fondo(bigint,date,text)'::regprocedure)) > 0 AS reabre_con_dos_monedas;

COMMIT;
