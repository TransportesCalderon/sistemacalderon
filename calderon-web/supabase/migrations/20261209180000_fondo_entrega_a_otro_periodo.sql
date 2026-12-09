-- Migración 447 · Fondos de choferes: una entrega de dinero también se puede pasar al período anterior o al siguiente
-- No cambia web.version_base. Necesita la 396 (cambiar de período gastos y vueltos).
--
-- Pedido (09/12/2026): la entrega FF-000006 del 27/10/2026 corresponde a octubre, pero por la fecha cayó en noviembre
-- (el período de noviembre empieza a fines de octubre). No había forma de corregirlo: el sistema dejaba cambiar de
-- período solo los gastos y los vueltos, no las entregas.
--
-- Qué cambia: fin.fn_cambiar_periodo_fondo acepta también entregas, con las mismas reglas de siempre (solo al período
-- anterior o al siguiente, con motivo, con los dos períodos abiertos y sin liquidación aprobada o pagada). Queda anotado
-- de qué período venía, quién lo cambió y por qué. La fecha, el importe y el banco de la entrega no se tocan.
-- No toca datos. Se puede correr más de una vez.
-- Resultado esperado: «migración 447 aplicada | las_entregas_se_pueden_pasar = true».

BEGIN;

DO $do$
DECLARE v text; k integer; par text[];
    cambios constant text[] := ARRAY[
        $a$IF m.tipo NOT IN ('gasto', 'devolucion') THEN$a$,
        $n$IF m.tipo NOT IN ('gasto', 'devolucion', 'entrega') THEN$n$,
        $a$RAISE EXCEPTION '% es %: solo se cambian de período los gastos y los vueltos (las entregas quedan en su período)',$a$,
        $n$RAISE EXCEPTION '% es %: los cierres no se cambian de período',$n$];
BEGIN
    IF to_regprocedure('fin.fn_cambiar_periodo_fondo(bigint[],date,text)') IS NULL THEN
        RAISE EXCEPTION 'Falta la migración 396 (cambiar de período en los fondos): avisar antes de seguir';
    END IF;
    v := replace(pg_get_functiondef('fin.fn_cambiar_periodo_fondo(bigint[],date,text)'::regprocedure), E'\r', '');
    IF position($x$'gasto', 'devolucion', 'entrega'$x$ IN v) = 0 THEN
        FOR k IN 1 .. array_length(cambios, 1) / 2 LOOP
            par := ARRAY[replace(cambios[2 * k - 1], E'\r', ''), replace(cambios[2 * k], E'\r', '')];
            IF (length(v) - length(replace(v, par[1], ''))) / length(par[1]) <> 1 THEN
                RAISE EXCEPTION 'Migración 447: fin.fn_cambiar_periodo_fondo no es la que esperaba (cambio % de 2: «%»): avisar antes de seguir', k, left(par[1], 60);
            END IF;
            v := replace(v, par[1], par[2]);
        END LOOP;
        EXECUTE v;
    END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

SELECT 'migración 447 aplicada' AS resultado,
       position($x$'gasto', 'devolucion', 'entrega'$x$ IN pg_get_functiondef('fin.fn_cambiar_periodo_fondo(bigint[],date,text)'::regprocedure)) > 0 AS las_entregas_se_pueden_pasar;

COMMIT;
