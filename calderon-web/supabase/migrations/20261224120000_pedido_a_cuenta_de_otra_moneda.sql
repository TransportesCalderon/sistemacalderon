-- =====================================================================================
-- Migración 508 · Pedidos de fondo: transferir pesos chilenos a una cuenta argentina del chofer
-- 24/12/2026
--   Como en Sueldos a pagar: de Vita salen CLP y le llegan pesos argentinos a la cuenta que elige el chofer.
--   · fin.fn_pedido_fondo_cuenta_destino (al pedir) y fin.fn_elegir_cuenta_pedido (cambiar la cuenta de un pedido sin
--     pagar) aceptan una cuenta del chofer en cualquier moneda. El pedido, la entrega y lo que debe el chofer siguen en
--     la moneda del pedido (CLP).
--   · Si no se elige cuenta, se propone la principal de la moneda del pedido, como siempre.
-- No toca datos ni activa RLS. Se puede correr más de una vez.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $do$
DECLARE
  v text;
  v2 text;
BEGIN
  -- 1) Al pedir con una cuenta elegida
  v := pg_get_functiondef('fin.fn_pedido_fondo_cuenta_destino()'::regprocedure);
  v2 := replace(v, 'AND c.chofer_id = NEW.chofer_id AND c.moneda = NEW.moneda AND c.eliminado_en IS NULL',
                   'AND c.chofer_id = NEW.chofer_id AND c.eliminado_en IS NULL');
  v2 := replace(v2, '''La cuenta elegida no es del chofer o no es en %'', NEW.moneda', '''La cuenta elegida no es del chofer''');
  IF v2 <> v THEN EXECUTE v2;
  ELSIF position('c.moneda = NEW.moneda' IN v) > 0 THEN RAISE EXCEPTION 'Migración 508: no pude cambiar fin.fn_pedido_fondo_cuenta_destino. No se cambió nada.';
  END IF;

  -- 2) Cambiar la cuenta de un pedido sin pagar
  v := pg_get_functiondef('fin.fn_elegir_cuenta_pedido(bigint,bigint)'::regprocedure);
  v2 := replace(v, 'AND c.chofer_id = p.chofer_id AND c.moneda = p.moneda AND c.eliminado_en IS NULL',
                   'AND c.chofer_id = p.chofer_id AND c.eliminado_en IS NULL');
  v2 := replace(v2, '''La cuenta no es del chofer o no es en %'', p.moneda', '''La cuenta no es del chofer''');
  IF v2 <> v THEN EXECUTE v2;
  ELSIF position('c.moneda = p.moneda' IN v) > 0 THEN RAISE EXCEPTION 'Migración 508: no pude cambiar fin.fn_elegir_cuenta_pedido. No se cambió nada.';
  END IF;
END $do$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'migración 508 aplicada' AS que,
       position('c.moneda = NEW.moneda' IN pg_get_functiondef('fin.fn_pedido_fondo_cuenta_destino()'::regprocedure)) = 0 AS al_pedir_cualquier_moneda,
       position('c.moneda = p.moneda' IN pg_get_functiondef('fin.fn_elegir_cuenta_pedido(bigint,bigint)'::regprocedure)) = 0 AS al_cambiar_cualquier_moneda;
