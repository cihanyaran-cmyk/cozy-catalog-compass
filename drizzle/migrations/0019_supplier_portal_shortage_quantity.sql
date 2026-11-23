DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.workflow_portal(text,text,text,integer)'::regprocedure) INTO definition;
 IF strpos(definition,'''quantity'',i.quantity,''unit_cost'',l.unit_cost')=0 THEN RAISE EXCEPTION 'Tedarikçi ürün adedi ifadesi bulunamadı'; END IF;
 definition:=replace(definition,'''quantity'',i.quantity,''unit_cost'',l.unit_cost','''quantity'',l.procurement_quantity,''unit_cost'',l.unit_cost');
 EXECUTE definition;
END $$;