// ==UserScript==
// @name         Reporte Direto
// @namespace    reporte-direto
// @version      62.0
// @description  Reportes BRAVOX no Monitoramento Last Mile. Botao flutuante.
// @match        https://envios.adminml.com/logistics/monitoring-distribution*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/bruno2marx/reporte-direto/main/reporte-direto.user.js
// @downloadURL  https://raw.githubusercontent.com/bruno2marx/reporte-direto/main/reporte-direto.user.js
// ==/UserScript==

/* Reporte Direto — roda dentro da pagina do Monitoramento Last Mile ja logada.
   Le os dados por tras do painel (as mesmas chamadas que a pagina faz),
   sem ler a tela, sem rolar lista e sem abrir motivo por motivo.
   O token da pagina e capturado so em memoria, nunca exibido nem salvo. */
(function () {
'use strict';

/* ================= utilidades puras ================= */
function dois(n) { n = Math.round(Number(n) || 0); return (n < 10 ? '0' : '') + n; }
function fmtPct(v, casas) {
  if (!isFinite(v)) v = 0;
  return v.toFixed(casas == null ? 1 : casas).replace('.', ',') + '%';
}
function hoje() {
  var d = new Date();
  return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear();
}
function primeiroSegundo(nome) {
  var p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (p.length <= 2) return p.join(' ');
  var lig = /^(de|da|do|das|dos)$/i;
  return lig.test(p[1]) && p[2] ? p[0] + ' ' + p[1] + ' ' + p[2] : p[0] + ' ' + p[1];
}
function normTxt(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/* ================= motivos: caseType / metricas -> modelo ================= */
var CASETYPE_MOTIVO = {
  BUYER_ABSENT: 'Cliente ausente', ABSENT: 'Cliente ausente', NOT_HOME: 'Cliente ausente',
  BUSINESS_CLOSED: 'Negócio fechado', CLOSED_BUSINESS: 'Negócio fechado',
  BAD_ADDRESS: 'Endereço incompleto/incorreto', INCOMPLETE_ADDRESS: 'Endereço incompleto/incorreto',
  ADDRESS_NOT_FOUND: 'Endereço incompleto/incorreto', WRONG_ADDRESS: 'Endereço incompleto/incorreto',
  BLOCKED_BY_KEYWORD: 'Palavra-chave incorreta', KEYWORD: 'Palavra-chave incorreta',
  WRONG_KEYWORD: 'Palavra-chave incorreta', BLOCKED: 'Suspenso por fraude',
  BUYER_REJECTED: 'Recusado', REJECTED: 'Recusado', REFUSED: 'Recusado',
  MISSING: 'Faltante', NOT_RECEIVED: 'Faltante', LOST: 'Faltante', PACKAGE_MISSING: 'Faltante',
  PNR_ON_ROUTE: 'Faltante', PNR: 'Faltante',
  DAMAGED: 'Avariado', PACKAGE_DAMAGED: 'Avariado',
  MISSROUTED: 'Pacote de outra área', WRONG_AREA: 'Pacote de outra área', OUT_OF_AREA: 'Pacote de outra área',
  UNVISITED_ADDRESS: 'Endereço não visitado', UNVISITED: 'Endereço não visitado', NOT_VISITED: 'Endereço não visitado',
  BUYER_MOVED: 'O comprador mudou de endereço', MOVED: 'O comprador mudou de endereço',
  INACCESSIBLE_ADDRESS: 'Área inacessível', INACCESSIBLE: 'Área inacessível',
  ROBBERY: 'Tentativa de roubo', THEFT: 'Tentativa de roubo', ROBBERY_ATTEMPT: 'Tentativa de roubo',
  FRAUD: 'Suspenso por fraude', SUSPECTED_FRAUD: 'Suspenso por fraude',
  SHIPMENT_CANCELLED: 'Envio cancelado', SHIPMENT_CANCELED: 'Envio cancelado',
  CANCELLED_SHIPMENT: 'Envio cancelado', CANCELED_SHIPMENT: 'Envio cancelado',
  CANCELLED: 'Cancelamento', CANCELED: 'Cancelamento', CANCELLATION: 'Cancelamento',
  NOT_AT_AGENCY: 'Não estava na agencia', NOT_IN_AGENCY: 'Não estava na agencia',
  AGENCY_CLOSED: 'Agencia fechada',
  LM_COLLECT_PROBLEM: 'Não coletado', COLLECT_PROBLEM: 'Não coletado', NOT_COLLECTED: 'Não coletado'
};
function motivoDeCaseType(ct) {
  var k = String(ct || '').toUpperCase().trim();
  if (CASETYPE_MOTIVO[k]) return CASETYPE_MOTIVO[k];
  for (var chave in CASETYPE_MOTIVO) if (k.indexOf(chave) >= 0) return CASETYPE_MOTIVO[chave];
  return k ? k.toLowerCase().replace(/_/g, ' ') : 'Outro motivo';
}
/* chave da metrica (sem _metric_summary) -> motivo do modelo */
var METRICA_MOTIVO = [
  ['failed_packages_bad_address', 'Endereço incompleto/incorreto'],
  ['failed_packages_blocked_by_keyword', 'Palavra-chave incorreta'],
  ['failed_packages_blocked', 'Suspenso por fraude'],
  ['failed_packages_business_closed', 'Negócio fechado'],
  ['failed_packages_buyer_absent', 'Cliente ausente'],
  ['failed_packages_buyer_rejected', 'Recusado'],
  ['failed_packages_missing', 'Faltante'],
  ['failed_packages_not_received', 'Faltante'],
  ['failed_packages_damaged', 'Avariado'],
  ['failed_packages_missrouted', 'Pacote de outra área'],
  ['failed_packages_unvisited_address', 'Endereço não visitado'],
  ['failed_packages_buyer_moved', 'O comprador mudou de endereço'],
  ['failed_packages_inaccessible_address', 'Área inacessível'],
  ['failed_packages_robbery', 'Tentativa de roubo'],
  ['failed_packages_theft', 'Tentativa de roubo'],
  ['failed_packages_lm_collect_problem', 'Não coletado'],
  ['failed_packages_fraud', 'Suspenso por fraude']
];
function achatarMetricas(valor, prefixo, out, profundidade) {
  out = out || {}; profundidade = profundidade || 0;
  if (valor == null || profundidade > 6) return out;
  if (typeof valor === 'number' || typeof valor === 'boolean') {
    if (prefixo) out[prefixo] = valor;
    return out;
  }
  if (typeof valor === 'string') {
    if (prefixo && /^[A-Za-z0-9_.:\-]{1,80}$/.test(valor)) out[prefixo] = valor;
    return out;
  }
  if (Array.isArray(valor)) {
    valor.forEach(function (item, i) {
      var nome = item && typeof item === 'object'
        ? (item.name || item.metric || item.key || item.type || null) : null;
      var base = nome ? String(nome) : (prefixo ? prefixo + '[' + i + ']' : '[' + i + ']');
      if (item && typeof item === 'object' && nome &&
          (item.value != null || item.total != null || item.count != null)) {
        var v = item.value != null ? item.value : (item.total != null ? item.total : item.count);
        achatarMetricas(v, base, out, profundidade + 1);
      } else achatarMetricas(item, base, out, profundidade + 1);
    });
    return out;
  }
  if (typeof valor === 'object') {
    var nomeObj = valor.name || valor.metric || valor.key || null;
    if (nomeObj && (valor.value != null || valor.total != null || valor.count != null)) {
      var vv = valor.value != null ? valor.value : (valor.total != null ? valor.total : valor.count);
      achatarMetricas(vv, String(nomeObj), out, profundidade + 1);
    }
    Object.keys(valor).forEach(function (k) {
      if (/token|authorization|cookie/i.test(k)) return;
      var caminho = prefixo ? prefixo + '.' + k : k;
      achatarMetricas(valor[k], caminho, out, profundidade + 1);
      /* Tambem registra a chave pura: a resposta pode vir aninhada
         (ex.: summaries.failed_packages_..._metric_summary.value). */
      if (k !== caminho) achatarMetricas(valor[k], k, out, profundidade + 1);
    });
  }
  return out;
}
function diagnosticoMetricas(metricas, erro) {
  var linhas = ['Diagnóstico das métricas brutas (sem token):'];
  if (erro) linhas.push('erro ao coletar métricas: ' + erro);
  if (metricas == null) { linhas.push('(sem resposta de métricas)'); return linhas.join('\n'); }
  var planas = achatarMetricas(metricas, '', {}, 0);
  var chaves = Object.keys(planas).sort();
  if (!chaves.length) linhas.push('(nenhum nome/valor numérico ou enum curto na resposta)');
  chaves.slice(0, 400).forEach(function (k) {
    linhas.push('- ' + k + ' = ' + planas[k]);
  });
  if (chaves.length > 400) linhas.push('... (' + (chaves.length - 400) + ' valores omitidos)');
  return linhas.join('\n');
}
function motivosDeMetricas(metricas) {
  var cont = {}, usados = {};
  var planas = achatarMetricas(metricas, '', {}, 0);
  Object.keys(planas).forEach(function (chaveCompleta) {
    var segmentos = chaveCompleta.split('.');
    var chave = segmentos.filter(function (seg) {
      return /^failed_packages_/.test(seg);
    })[0] || segmentos[segmentos.length - 1];
    if (/_retryable_metric_summary$/.test(chave)) return; /* subconjunto reversivel, nao somar */
    var base = chave.replace(/_metric_summary$/, '');
    for (var i = 0; i < METRICA_MOTIVO.length; i++) {
      if (base === METRICA_MOTIVO[i][0]) {
        var mot = METRICA_MOTIVO[i][1];
        if (usados[mot]) return; /* missing x not_received: nao dobrar */
        usados[mot] = true;
        cont[mot] = Number(planas[chaveCompleta]) || 0;
        return;
      }
    }
  });
  return cont;
}

/* ================= mapeamento das respostas ================= */
function orhMinutos(v) {
  if (v == null || !isFinite(Number(v))) return null;
  v = Number(v);
  if (v <= 0) return 0;
  if (v <= 24) return Math.round(v * 60);        /* horas */
  if (v > 24 * 60) return Math.round(v / 60);    /* segundos */
  return Math.round(v);                          /* minutos */
}
function fmtOrh(min) {
  if (min == null) return null;
  return dois(Math.floor(min / 60)) + ':' + dois(min % 60);
}
function textoCampo(v) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object')
    return String(v.name || v.carrierName || v.fantasyName || v.nome ||
      v.type || v.tipo || v.code || v.id || v.facilityId || '');
  return '';
}
function primeiroTextoCampo(valores) {
  for (var i = 0; i < valores.length; i++) {
    var t = textoCampo(valores[i]).trim();
    if (t) return t;
  }
  return '';
}
function carrierBravox(carrier) {
  var norm = String(carrier || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  return norm.indexOf('BRAVOX') >= 0;
}
function mapearRota(r) {
  r = r || {};
  var c = r.counters || {};
  var status = String(r.status || '').toLowerCase();
  var checkpoint = [r.internalCheckpoint, r.internal_checkpoint, r.checkpoint,
    r.substatus, r.routeStatus, r.status].filter(Boolean).join(' ');
  var nomeMotorista = (r.driver && r.driver.driverName) ? String(r.driver.driverName) : '';
  return {
    id: r.id != null ? String(r.id) : null,
    cluster: r.cluster ? String(r.cluster) : '',
    nome: nomeMotorista,
    checkpoint: checkpoint,
    naoAtribuida: !nomeMotorista.trim(),
    noXpt: /xpt|at_destination/i.test(checkpoint),
    carrier: primeiroTextoCampo([r.carrier, r.carrierName, r.transportadora,
      r.transporter, r.company]),
    origem: r.__rdOrigem || 'replay',
    serviceCenterId: primeiroTextoCampo([r.serviceCenterId, r.service_center_id]),
    facilityId: primeiroTextoCampo([r.facilityId, r.facility_id,
      r.destinationFacilityId, r.destination_facility_id,
      r.destinationFacility && (r.destinationFacility.id || r.destinationFacility.facilityId),
      r.facility && (r.facility.id || r.facility.facilityId),
      r.node && (r.node.id || r.node.facilityId),
      r.plannedRoute && (r.plannedRoute.facilityId || r.plannedRoute.destinationFacilityId)]),
    facilityType: [
      r.destinationFacilityType, r.destination_facility_type,
      r.facilityType, r.facility_type, r.nodeType, r.node_type, r.tipoNodo,
      r.destinationFacility && (r.destinationFacility.type || r.destinationFacility.facilityType),
      r.facility && (r.facility.type || r.facility.facilityType),
      r.node && (r.node.type || r.node.nodeType),
      r.plannedRoute && (r.plannedRoute.destinationFacilityType ||
        r.plannedRoute.facilityType || r.plannedRoute.nodeType),
      r.type
    ].map(textoCampo).filter(Boolean).join(' '),
    total: Number(c.total) || 0,
    entregues: Number(c.delivered) || 0,
    pendentes: Number(c.pending) || 0,
    falhas: r.failedPackages != null ? Number(r.failedPackages) || 0 : (Number(c.notDelivered) || 0),
    falhasPainel: r.failedPackages != null ? Number(r.failedPackages) || 0 : (Number(c.notDelivered) || 0),
    falhasExibidas: null,
    failedPackages: r.failedPackages != null ? Number(r.failedPackages) : null,
    naoEntregues: c.notDelivered != null ? Number(c.notDelivered) : null,
    fromRoutes: c.fromRoutes != null ? Number(c.fromRoutes) : null,
    toRoutes: c.toRoutes != null ? Number(c.toRoutes) : null,
    hasAmbulance: typeof r.hasAmbulance === 'boolean' ? r.hasAmbulance : null,
    isUnplannedRoute: typeof r.isUnplannedRoute === 'boolean' ? r.isUnplannedRoute : null,
    status: status,
    finalizada: status === 'close' || status === 'closed' || status === 'cancelled',
    emAndamento: status === 'active',
    ambulancia: !!r.isUnplannedRoute,
    orhMin: orhMinutos(r.timingData && r.timingData.orh),
    detalhes: []
  };
}
function listaDetalhesBruta(json) {
  if (!json) return [];
  if (Array.isArray(json)) return json;
  var chaves = ['failedRouteDetails', 'routeDetails', 'failedDetails', 'details', 'items', 'data'];
  for (var i = 0; i < chaves.length; i++) {
    if (Array.isArray(json[chaves[i]])) return json[chaves[i]];
    if (json[chaves[i]] && typeof json[chaves[i]] === 'object') {
      var dentro = listaDetalhesBruta(json[chaves[i]]);
      if (dentro.length) return dentro;
    }
  }
  return [];
}
function quantidadeDetalhe(d) {
  /* Coleta: packages e a qtd de insucessos da parada (Joao Vitor Q6
     P60 packages=5, painel 5). Demais: tocPackages e a contagem do
     caso; packages pode ser o total do shipment. */
  if (d && d.isPickup === true && d.packages != null) {
    var qp = Number(d.packages);
    if (isFinite(qp) && qp > 0) return Math.round(qp);
  }
  var q = d && d.tocPackages != null ? Number(d.tocPackages) :
    (d && d.failedPackages != null ? Number(d.failedPackages) : 1);
  return isFinite(q) && q > 0 ? Math.round(q) : 1;
}
var MOTIVO_COLETA = {
  PACKAGE_PLACE: 'Não estão na agência',
  NOT_AT_AGENCY: 'Não estão na agência', NOT_IN_AGENCY: 'Não estão na agência',
  AGENCY_CLOSED: 'Agência fechada', BUSINESS_CLOSED: 'Comércio fechado',
  NOT_READY: 'Pacotes não prontos', NOT_PREPARED: 'Pacotes não preparados',
  ABSENT: 'Cliente ausente', BUYER_ABSENT: 'Cliente ausente',
  REJECTED: 'Recusado', REFUSED: 'Recusado',
  MISSING: 'Faltante', LOST: 'Faltante', DAMAGED: 'Avariado',
  BAD_ADDRESS: 'Endereço incorreto', WRONG_ADDRESS: 'Endereço incorreto'
};
function motivoColeta(d) {
  var e = enumFalha(d);
  var chaves = [normalizarCaseType(e.substatus), normalizarCaseType(e.status)];
  for (var i = 0; i < chaves.length; i++)
    if (chaves[i] && MOTIVO_COLETA[chaves[i]]) return MOTIVO_COLETA[chaves[i]];
  var bruto = (e.substatus || e.status || '').trim();
  if (!bruto) return '';
  var m = motivoDeCaseType(bruto);
  if (m && m !== 'Outro motivo') return m;
  var txt = bruto.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return txt ? txt.charAt(0).toUpperCase() + txt.slice(1) : '';
}
function somaQuantidadeDetalhes(dets) {
  return (dets || []).reduce(function (s, d) { return s + (Number(d.quantidade) || 1); }, 0);
}

function normalizarCaseType(ct) {
  return String(ct || '').toUpperCase().trim().replace(/[\s-]+/g, '_');
}
function caseTypeConhecido(ct) {
  var k = normalizarCaseType(ct);
  if (!k || k === 'OTHER' ||
      k === 'OTHER_REASON' || k === 'TRANSFERRED' || k === 'AMBULANCE') return false;
  if (Object.prototype.hasOwnProperty.call(CASETYPE_MOTIVO, k)) return true;
  for (var chave in CASETYPE_MOTIVO) if (k.indexOf(chave) >= 0) return true;
  return false;
}
function detalhePNR(d) {
  var k = normalizarCaseType(d && d.caseType);
  return k === 'PNR_ON_ROUTE' || k === 'PNR';
}
function enumFalha(d) {
  /* failureStatus/failureSubstatus vem no detalhe sem caseType. No
     diagnostico 24/12 eles saiam '-' porque o filtro de extras so
     aceitava enum MAIUSCULO; valores minusculos/mistos eram escondidos. */
  var fs = String((d && d.failureStatus) || '').trim();
  var fss = String((d && d.failureSubstatus) || '').trim();
  return { status: fs, substatus: fss, texto: normalizarCaseType(fs + ' ' + fss) };
}
function detalheFalhaSemCase(d) {
  /* Sem caseType nem sempre e ambulancia: Graciela R1 P42 faltante
     sozinho, P44/P48 dois pacotes (um entregue, um faltante) vieram
     sem caseType/hasTocCase=false igual transferido. O que separa e
     failureStatus/failureSubstatus presente indicando falha. Sem
     failureStatus (Joao Vitor P01/P02/P30, Graciela P19) continua
     transferido/ambulancia. Valor de entregue/transferido/cancelado
     nao vira insucesso. */
  if (!d || detalheColeta(d) || caseTypeConhecido(d.caseType)) return false;
  var e = enumFalha(d);
  if (!e.status && !e.substatus) return false;
  if (/DELIVERED|SUCCESS|TRANSFER|AMBULANCE|CANCEL|RETURNED|RESOLVED|COMPLETED/.test(e.texto) &&
      !/NOT_DELIVERED|UNDELIVERED|FAILED|FAILURE|MISSING|PNR|LOST|NOT_RECEIVED/.test(e.texto))
    return false;
  return true;
}
function motivoFalhaSemCase(d) {
  var e = enumFalha(d);
  /* Airton M5 24/12: failureSubstatus=blocked e Envio suspenso por
     fraude. Nao confundir com blocked_by_keyword (Jeferson M4), que e
     Palavra-chave incorreta: por isso a comparacao e exata. */
  if (normalizarCaseType(e.substatus) === 'BLOCKED') return 'Suspenso por fraude';
  if (normalizarCaseType(e.substatus) === 'BLOCKED_BY_KEYWORD')
    return 'Palavra-chave incorreta';
  if (/MISSING|PNR|LOST|NOT_RECEIVED|FALTANTE|NOT_DELIVERED|UNDELIVERED|FAILED|FAILURE/.test(e.texto))
    return 'Faltante';
  var m = motivoDeCaseType(e.substatus || e.status);
  return m && m !== 'Outro motivo' ? m : 'Faltante';
}
function detalheReal(d) {
  /* Diagnostico real (23-24/12): insucesso de verdade vem hasTocCase=true
     com caseType; transferido/ambulancia vem hasTocCase=false e sem
     caseType. PNR_ON_ROUTE e o Faltante (Edson R7, parada 20). */
  return !!(d && ((d.hasTocCase === true && caseTypeConhecido(d.caseType)) ||
    detalheFalhaSemCase(d)));
}
function detalheAmbulancia(d) {
  /* Confirmado 24/12 SMS2: Graciela P19/P42 e Joao Vitor P01/P02/P30
     vieram Outro motivo sem caseType e hasTocCase=false: sao pacotes
     transferidos por ambulancia, nao insucesso da rota. Excluir sempre,
     nunca exibir Outro motivo. Coleta (isPickup) e a excecao: Falha de
     Coleta. PNR tem caseType conhecido: e Faltante, fica. */
  if (!d || detalheColeta(d) || detalheFalhaSemCase(d)) return false;
  if (!normalizarCaseType(d.caseType)) return true;
  return !caseTypeConhecido(d.caseType) && d.hasTocCase === false;
}
function detalheCancelado(d) {
  /* Confirmado 24/12 SMS2: Joao Vitor Q6 P16 BUYER_ABSENT CANCELLED era
     pacote pego por ambulancia e entregue. CANCELLED/CANCELED e caso
     cancelado/revertido/entregue: excluir sempre, igual sem-caseType. */
  var st = String((d && d.statusId) || '').toUpperCase().trim();
  return st === 'CANCELLED' || st === 'CANCELED';
}
function detalheEnvioCancelado(d) {
  /* IDs de insucessos: 'Envio cancelado' e motivo proprio (exemplo
     Matheus A14 26/12). So entra quando caseType/failure indica
     cancelamento do envio; statusId=CANCELLED sozinho continua sendo
     caso cancelado/revertido/entregue por ambulancia (Joao Vitor P16). */
  if (!d) return false;
  var ct = normalizarCaseType(d.caseType);
  if (/CANCEL/.test(ct)) return true;
  if (d.motivo === 'Envio cancelado' || d.motivo === 'Cancelamento') return true;
  var e = enumFalha(d);
  return /CANCEL/.test(e.texto);
}
function incluirCancelados(opcoes) {
  /* Reportes que incluem cancelado nao reversivel: IDs de insucessos
     do dia, Finais SMR1/SPR6 (v27), Matriz de Fechamento (v29) e
     Monitoramento (v34) e Ranking DS (v35: VL1 INACCESSIBLE e J9
     BAD_ADDRESS cancelados fechavam os 62 do SPR9).
     Motoristas segue excluindo. */
  return !!(opcoes && (opcoes.idsInsucessos ||
    opcoes.incluirCanceladosNaoReversiveis));
}
function detalheCanceladoIncluivelIds(d) {
  /* IDs de insucessos do dia e Finais SMR1/SPR6 (Bruno 26/12):
     'Faltam dados do endereco' (BAD_ADDRESS) vinha statusId=CANCELLED
     e sumia do reporte (T6_AM1 SMR1: painel 5, exibidos 1, 4
     BAD_ADDRESS cancelados excluidos). Nesses reportes, detalhe
     cancelado com caseType conhecido entra quando e BAD_ADDRESS ou
     motivo nao reversivel; reversivel cancelado (BUYER_ABSENT tipo
     Joao Vitor P16, BUSINESS_CLOSED) continua fora, salvo se o case
     indica envio cancelado. Transferido/ambulancia (sem caseType
     conhecido) continua fora. Nos outros reportes nada muda:
     CANCELLED segue excluido. */
  if (!d || !detalheCancelado(d)) return false;
  if (detalheEnvioCancelado(d)) return true;
  if (detalheAmbulancia(d) || !caseTypeConhecido(d.caseType)) return false;
  var ct = normalizarCaseType(d.caseType);
  if (['BAD_ADDRESS','INCOMPLETE_ADDRESS','ADDRESS_NOT_FOUND',
       'WRONG_ADDRESS'].indexOf(ct) >= 0) return true;
  return !detalheReversivel(d);
}
function detalheExcluivelEmExcesso(d, opcoes) {
  if (incluirCancelados(opcoes) && detalheCanceladoIncluivelIds(d))
    return false;
  return detalheAmbulancia(d) || detalheCancelado(d);
}
function falhasExibidasDe(r) {
  if (r && r.falhasExibidas != null) return Number(r.falhasExibidas) || 0;
  return Number(r && r.falhas) || 0;
}
function ajustarFalhasRota(rota, dets) {
  var diag = dets && dets.diagnostico;
  if (!rota || !diag || diag.falhasExibidas == null) return rota;
  if (!dets.length && !diag.transferidosExcluidos && !diag.canceladosExcluidos) return rota;
  if (rota.falhasPainel == null) rota.falhasPainel = Number(rota.falhas) || 0;
  rota.falhasExibidas = diag.falhasExibidas;
  rota.falhas = diag.falhasExibidas;
  return rota;
}
function detalheColeta(d) {
  return !!(d && d.isPickup === true);
}
function detalheSemCaseType(d) {
  /* Coleta sem caseType nao e Outro motivo: e Falha de Coleta. */
  return !normalizarCaseType(d && d.caseType) && !detalheColeta(d) &&
    !detalheFalhaSemCase(d);
}
function detalheDefinitivo(d) {
  var st = String((d && d.statusId) || '').toUpperCase().trim();
  /* CANCELLED nem chega aqui: e excluido sempre em mapearDetalhes. */
  return st === 'CLOSED_UNSOLVED' || detalheColeta(d) || detalheFalhaSemCase(d) ||
    (caseTypeConhecido(d && d.caseType) && !detalheReversivel(d));
}
function detalheReversivel(d) {
  var ct = String((d && d.caseType) || '').toUpperCase().trim();
  return ['BUYER_ABSENT','ABSENT','NOT_HOME','BUSINESS_CLOSED','CLOSED_BUSINESS',
    'BAD_ADDRESS','INCOMPLETE_ADDRESS','ADDRESS_NOT_FOUND','WRONG_ADDRESS'].indexOf(ct) >= 0;
}
function pesoStatusDetalhe(d) {
  var st = String((d && d.statusId) || '').toUpperCase().trim();
  if (st === 'CLOSED_UNSOLVED') return 5;
  if (st === 'NEW' || st === 'OPEN' || st === 'ACTIVE' || st === 'PENDING') return 4;
  if (st === 'CLOSED_RESOLVED') return 3;
  return 0;
}
function compararSelecaoDetalhes(a, b) {
  /* Maior quantidade ate o alvo; depois reversiveis, motivos conhecidos,
     status conhecido e numero de detalhes. Sem inventar significado novo:
     e apenas desempate conservador quando ha excesso bruto. */
  var campos = ['quantidade','qtdEnvioCancelado','qtdIncluidoCancelado','qtdUnsolved','qtdPNR','qtdColeta','qtdResolved','qtdReal','qtdDefinitivo','qtdConhecido','qtdToc','pesoStatus','qtdReversivel','contagem'];
  for (var i = 0; i < campos.length; i++) {
    if (a[campos[i]] !== b[campos[i]]) return a[campos[i]] - b[campos[i]];
  }
  return 0;
}
function selecionarDetalhesSemExcesso(dets, alvo, opcoes) {
  alvo = Math.max(0, Math.round(Number(alvo) || 0));
  if (!alvo) return [];
  /* PNR entra como Faltante. Sem caseType (exceto coleta) e ambulancia/
     transferido e CANCELLED e caso cancelado/revertido/entregue: ambos
     excluidos sempre, mesmo que a soma fique abaixo dos insucessos do
     painel. O alvo e teto, nao meta forcada. Definitivo ganha de
     reversivel CLOSED_RESOLVED. */
  dets = dets.filter(function (d) { return !detalheExcluivelEmExcesso(d, opcoes); });
  if (somaQuantidadeDetalhes(dets) <= alvo) return dets.slice();
  var estados = {};
  estados[0] = { quantidade: 0, qtdEnvioCancelado: 0, qtdIncluidoCancelado: 0, qtdUnsolved: 0, qtdPNR: 0, qtdResolved: 0, qtdCancelado: 0,
    qtdReal: 0, qtdDefinitivo: 0, qtdColeta: 0, qtdConhecido: 0, qtdToc: 0,
    qtdReversivel: 0, pesoStatus: 0, contagem: 0, indices: [] };
  dets.forEach(function (d, idx) {
    var q = Math.max(1, Math.round(Number(d.quantidade) || 1));
    Object.keys(estados).map(Number).sort(function (a,b) { return b-a; }).forEach(function (atual) {
      var novaQtd = atual + q;
      if (novaQtd > alvo) return;
      var base = estados[atual];
      var stD = String(d.statusId || '').toUpperCase().trim();
      var candidato = {
        quantidade: novaQtd,
        qtdEnvioCancelado: base.qtdEnvioCancelado + (detalheEnvioCancelado(d) ? q : 0),
        qtdIncluidoCancelado: base.qtdIncluidoCancelado +
          ((incluirCancelados(opcoes) && detalheCanceladoIncluivelIds(d)) ? q : 0),
        qtdUnsolved: base.qtdUnsolved + (stD === 'CLOSED_UNSOLVED' ? q : 0),
        qtdPNR: base.qtdPNR + (detalhePNR(d) ? q : 0),
        qtdResolved: base.qtdResolved + (stD === 'CLOSED_RESOLVED' ? q : 0),
        qtdCancelado: base.qtdCancelado + ((stD === 'CANCELLED' || stD === 'CANCELED') ? q : 0),
        qtdReal: base.qtdReal + (detalheReal(d) ? q : 0),
        qtdDefinitivo: base.qtdDefinitivo + (detalheDefinitivo(d) ? q : 0),
        qtdColeta: base.qtdColeta + (detalheColeta(d) ? q : 0),
        qtdConhecido: base.qtdConhecido + (caseTypeConhecido(d.caseType) ? q : 0),
        qtdToc: base.qtdToc + (d.hasTocCase === true ? q : 0),
        qtdReversivel: base.qtdReversivel + (detalheReversivel(d) ? q : 0),
        pesoStatus: base.pesoStatus + pesoStatusDetalhe(d) * q,
        contagem: base.contagem + 1,
        indices: base.indices.concat(idx)
      };
      if (!estados[novaQtd] || compararSelecaoDetalhes(candidato, estados[novaQtd]) > 0)
        estados[novaQtd] = candidato;
    });
  });
  var melhor = null;
  Object.keys(estados).forEach(function (q) {
    if (!melhor || compararSelecaoDetalhes(estados[q], melhor) > 0) melhor = estados[q];
  });
  var escolhidos = {};
  (melhor ? melhor.indices : []).forEach(function (i) { escolhidos[i] = true; });
  return dets.filter(function (_, i) { return escolhidos[i]; });
}
function reconciliarQuantidades(dets, falhasPainel) {
  /* Jeferson M4 24/12: agencia (place) fechada gerou 1 caso BUYER_ABSENT
     na parada 29 com packages=47 e tocPackages=1, mais 1 palavra-chave;
     painel=48. A quantidade real do caso e packages, nao tocPackages.
     Mateus M6: painel 11, soma exibida 10, parada 21 packages=8 ganha +1.
     Regra: se painel > soma exibida, distribuir a diferenca aos detalhes
     mantidos com packages > quantidade, maior packages primeiro, teto
     packages. Casos fechados (painel = soma, ex. SMS2 v11) nao mudam. */
  var alvo = falhasPainel == null ? null : Math.round(Number(falhasPainel));
  if (alvo == null || !isFinite(alvo)) return 0;
  var diferenca = alvo - somaQuantidadeDetalhes(dets);
  if (diferenca <= 0) return 0;
  var elegiveis = (dets || []).map(function (d, i) { return { d: d, i: i }; })
    .filter(function (x) {
      var pacotes = Number(x.d.packages);
      return isFinite(pacotes) && pacotes > (Number(x.d.quantidade) || 1);
    })
    .sort(function (a, b) {
      return Number(b.d.packages) - Number(a.d.packages) ||
        ((a.d.parada == null ? 9999 : a.d.parada) -
         (b.d.parada == null ? 9999 : b.d.parada)) || a.i - b.i;
    });
  var distribuido = 0;
  elegiveis.forEach(function (x) {
    if (diferenca <= 0) return;
    var teto = Math.round(Number(x.d.packages));
    var atual = Math.max(1, Math.round(Number(x.d.quantidade) || 1));
    var acrescimo = Math.min(diferenca, teto - atual);
    if (acrescimo <= 0) return;
    x.d.quantidade = atual + acrescimo;
    diferenca -= acrescimo;
    distribuido += acrescimo;
  });
  return distribuido;
}
function valorDiag(v) {
  if (v == null || v === '') return '-';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80);
}
function parseParada(v) {
  if (v == null) return null;
  var txt = String(v).trim();
  if (!txt || txt === '-' || txt === '—' || txt === '–') return null;
  var n = Number(txt);
  return isFinite(n) ? n : null;
}
function extrasDetalhe(d) {
  /* Diagnostico ambulancia: TODAS as chaves do detalhe bruto e subchaves
     de objetos, mas valores so boolean/enum curto/numero. Nunca IDs,
     mensagem, endereco, nome ou texto livre. Chave sensivel aparece so
     com valor '-' para sabermos que o campo existe sem vazar conteudo. */
  var sensivel = /id$|ids$|message|address|name|phone|document|cpf|url|token|label|description|reference|latitude|longitude/i;
  /* Enums de falha/preferencia sao seguros e sao justamente o que separa
     faltante sem caseType de transferido: nunca esconder. */
  var liberado = /^(failureStatus|failureSubstatus|deliveryPreference|statusId|caseType)$/;
  var out = {};
  function registrar(chave, v) {
    if (sensivel.test(chave) && !liberado.test(chave)) { out[chave] = '-'; return; }
    if (typeof v === 'boolean' || typeof v === 'number') out[chave] = v;
    else if (v == null) out[chave] = '-';
    else if (typeof v === 'string' && /^[A-Za-z0-9_.:\-]{1,60}$/.test(v)) out[chave] = v;
    else if (Array.isArray(v)) out[chave] = 'array:' + v.length;
    else out[chave] = '-';
  }
  Object.keys(d || {}).forEach(function (k) {
    var v = d[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      registrar(k, v);
      Object.keys(v).forEach(function (sk) { registrar(k + '.' + sk, v[sk]); });
    } else registrar(k, v);
  });
  return out;
}
function unirDetalhesJsons(jsons) {
  var todos = [];
  (jsons || []).forEach(function (j) { todos = todos.concat(listaDetalhesBruta(j)); });
  return { failedRouteDetails: todos };
}
function mapearDetalhes(json, rota, opcoes) {
  var canceladosMode = incluirCancelados(opcoes);
  var lista = listaDetalhesBruta(json);
  var dets = lista.filter(function (d) { return d && typeof d === 'object'; }).map(function (d) {
    return {
      parada: parseParada(d.stopSequence != null ? d.stopSequence : d.stop),
      ordem: d.orderLabel != null ? String(d.orderLabel) : '',
      stopId: d.stopId != null ? String(d.stopId) : null,
      pacote: d.shipmentId != null ? String(d.shipmentId) :
        (d.packageId != null ? String(d.packageId) : null),
      motivo: (d.isPickup === true && !caseTypeConhecido(d.caseType || d.reason || d.failureReason || d.type))
        ? 'Falha de Coleta'
        : (detalheFalhaSemCase({ caseType: d.caseType || d.reason || d.failureReason || d.type || '',
              isPickup: d.isPickup, failureStatus: d.failureStatus,
              failureSubstatus: d.failureSubstatus })
            ? motivoFalhaSemCase(d)
            : motivoDeCaseType(d.caseType || d.reason || d.failureReason || d.type)),
      caseType: d.caseType || d.reason || d.failureReason || d.type || '',
      statusId: d.statusId || d.status || '',
      caseId: d.caseId != null ? String(d.caseId) : null,
      /* Faltante parcial (P44/P48: 2 pacotes, 1 entregue, 1 faltante)
         conta 1, nunca o total de pacotes da parada. */
      quantidade: detalheFalhaSemCase({ caseType: d.caseType || d.reason || d.failureReason || d.type || '',
          isPickup: d.isPickup, failureStatus: d.failureStatus,
          failureSubstatus: d.failureSubstatus }) ? 1 : quantidadeDetalhe(d),
      motivoColeta: d.isPickup === true ? motivoColeta(d) : '',
      failureStatus: d.failureStatus != null ? String(d.failureStatus) : '',
      failureSubstatus: d.failureSubstatus != null ? String(d.failureSubstatus) : '',
      deliveryPreference: d.deliveryPreference != null ? String(d.deliveryPreference) : '',
      packages: d.packages != null ? Number(d.packages) : null,
      tocPackages: d.tocPackages != null ? Number(d.tocPackages) : null,
      hasTocCase: typeof d.hasTocCase === 'boolean' ? d.hasTocCase : null,
      isPickup: typeof d.isPickup === 'boolean' ? d.isPickup : null,
      hasRetrySuggestion: typeof d.hasRetrySuggestion === 'boolean' ? d.hasRetrySuggestion : null,
      extras: extrasDetalhe(d)
    };
  });
  var brutos = dets.length;
  /* Dedupe pelo caso. O mesmo shipment pode ter mais de um caso/pacote;
     dedupe so por shipmentId apagava insucesso de verdade. */
  var vistos = {};
  dets = dets.filter(function (d) {
    var chave = d.caseId ? 'case:' + d.caseId :
      (d.pacote ? 'ship:' + d.pacote + '|' + d.parada + '|' + d.caseType + '|' + d.statusId +
        '|' + (d.failureStatus || '') + '|' + (d.failureSubstatus || '') : null);
    if (!chave) return true;
    if (vistos[chave]) return false;
    vistos[chave] = true;
    return true;
  });
  var aposDedupe = dets.length;
  var todosAposDedupe = dets.slice();
  var descartadosResolvidos = 0;
  /* Ambulancia/transferido (sem caseType, hasTocCase=false, exceto coleta)
     sai sempre, confirmado Graciela P19/P42 e Joao Vitor P01/P02/P30.
     CANCELLED tambem sai: Joao Vitor P16 era pacote pego por
     ambulancia e entregue. Excecao no IDs de insucessos e nos
     Finais SMR1/SPR6: BAD_ADDRESS/nao reversivel cancelado entra
     (detalheCanceladoIncluivelIds). Nao forcar soma detalhes = insucessos do
     painel/toRoutes: exibidos = qtd de motivos reais apos exclusoes. */
  var transferidos = dets.filter(function (d) {
    return detalheAmbulancia(d) && !detalheCancelado(d) &&
      !(canceladosMode && detalheCanceladoIncluivelIds(d));
  });
  var cancelados = dets.filter(function (d) {
    return detalheCancelado(d) &&
      !(canceladosMode && detalheCanceladoIncluivelIds(d));
  });
  var candidatos = dets.filter(function (d) {
    if (canceladosMode && detalheCanceladoIncluivelIds(d)) return true;
    return !detalheAmbulancia(d) && !detalheCancelado(d);
  });
  var excluidosSempre = transferidos.concat(cancelados);
  var excedentes = excluidosSempre.slice();
  var falhasPainel = rota ? (rota.falhasPainel != null ? Number(rota.falhasPainel)
    : (rota.falhas != null ? Number(rota.falhas) : null)) : null;
  if (falhasPainel != null && (somaQuantidadeDetalhes(candidatos) > falhasPainel ||
      candidatos.some(detalhePNR))) {
    var selecionados = selecionarDetalhesSemExcesso(candidatos, falhasPainel, opcoes);
    excedentes = excluidosSempre.concat(candidatos.filter(function (d) {
      return selecionados.indexOf(d) < 0;
    }));
    descartadosResolvidos = excedentes.filter(function (d) {
      return d.statusId === 'CLOSED_RESOLVED';
    }).length;
    dets = selecionados;
  } else {
    dets = candidatos;
  }
  var quantidadeReconciliada = reconciliarQuantidades(dets, falhasPainel);
  var qtdReal = somaQuantidadeDetalhes(dets);
  /* Exibidos = motivos reais apos excluir ambulancia e cancelados.
     Sem forcar painel nem toRoutes (Q6 painel 5 -> so coleta 01;
     R1 painel 7 -> 04 sem P64 cancelado e sem P19/P42 ambulancia). */
  var falhasExibidas = qtdReal;
  /* v62: completar IDs nao pode inflar quantidade alem do painel
     (ambulancia 33 painel, motivos 47 apos completar). Reduz excesso
     dos detalhes agrupados maiores. */
  var excessoQtd = somaQuantidadeDetalhes(dets) - painel;
  if (painel && excessoQtd > 0) {
    dets.slice().sort(function(a,b){return (Number(b.quantidade)||1)-(Number(a.quantidade)||1);})
      .forEach(function(d){ if(excessoQtd<=0)return; var q=Number(d.quantidade)||1; var corta=Math.min(excessoQtd,q-1); if(corta>0){d.quantidade=q-corta; excessoQtd-=corta;} });
  }
  dets.sort(function (a, b) {
    var pa = a.parada == null ? 9999 : a.parada, pb = b.parada == null ? 9999 : b.parada;
    return pa - pb || String(a.caseType).localeCompare(String(b.caseType));
  });
  dets.diagnostico = {
    brutos: brutos,
    aposDedupe: aposDedupe,
    mantidos: dets.length,
    quantidade: somaQuantidadeDetalhes(dets),
    resolvidos: dets.filter(function (d) { return d.statusId === 'CLOSED_RESOLVED'; }).length,
    naoResolvidos: dets.filter(function (d) { return d.statusId !== 'CLOSED_RESOLVED'; }).length,
    descartadosResolvidos: descartadosResolvidos,
    packagesSoma: dets.reduce(function (s, d) { return s + (Number(d.packages) || 0); }, 0),
    tocPackagesSoma: dets.reduce(function (s, d) { return s + (Number(d.tocPackages) || 0); }, 0),
    excedentes: excedentes.length,
    excedentesQuantidade: somaQuantidadeDetalhes(excedentes),
    transferidosExcluidos: transferidos.length,
    transferidosQuantidade: somaQuantidadeDetalhes(transferidos),
    canceladosExcluidos: cancelados.length,
    canceladosQuantidade: somaQuantidadeDetalhes(cancelados),
    canceladosIncluidos: dets.filter(function (d) {
      return canceladosMode && detalheCanceladoIncluivelIds(d);
    }).length,
    falhasPainel: falhasPainel,
    quantidadeReconciliada: quantidadeReconciliada,
    falhasExibidas: falhasExibidas,
    qtdReal: qtdReal,
    semCaseType: dets.filter(detalheSemCaseType).length,
    semCaseTypeQuantidade: somaQuantidadeDetalhes(dets.filter(detalheSemCaseType)),
    desconhecidos: dets.filter(function (d) {
      return !detalheSemCaseType(d) && !caseTypeConhecido(d.caseType);
    }).length,
    reais: dets.filter(detalheReal).length,
    detalhes: todosAposDedupe.slice().sort(function (a, b) {
      var pa = a.parada == null ? 9999 : a.parada, pb = b.parada == null ? 9999 : b.parada;
      return pa - pb || String(a.caseType).localeCompare(String(b.caseType));
    }).map(function (d) {
      return {
        cluster: rota && rota.cluster ? String(rota.cluster) : '',
        stop: d.parada, caseType: d.caseType, statusId: d.statusId,
        hasTocCase: d.hasTocCase, tocPackages: d.tocPackages,
        packages: d.packages, isPickup: d.isPickup,
        hasRetrySuggestion: d.hasRetrySuggestion,
        failureStatus: d.failureStatus || '', failureSubstatus: d.failureSubstatus || '',
        deliveryPreference: d.deliveryPreference || '', extras: d.extras || {},
        resultado: cancelados.indexOf(d) >= 0 ? 'cancelado-excluido'
          : (transferidos.indexOf(d) >= 0 ? 'ambulancia-excluida'
          : (excedentes.indexOf(d) >= 0 ? 'excedente'
          : (canceladosMode && detalheCanceladoIncluivelIds(d)
              ? 'incluido-cancelado' : 'mantido')))
      };
    })
  };
  return dets;
}

/* ===== v36: completar IDs pelo detalhe completo da rota =====
   Descoberta Bruno 27/12 (Q12 EMS9): route-detail SEM failedRoutesTab
   (so routeId+siteId) retorna stops[].orders[].transportUnits e
   relatedEntities[] com TODOS os pacotes; failedRouteDetails agrupa
   parada com 9 pacotes num detalhe so com 1 shipmentId (faltavam 13
   IDs na EMS9). A variante omitida ja e essa chamada: reaproveita a
   resposta quando ela veio; so chama de novo se nao veio. */
function idPacoteLongo(v) {
  if (v == null) return null;
  var t = String(v).trim();
  return /^\d{8,}$/.test(t) ? t : null;
}
function textoStatusPacote(obj) {
  if (!obj || typeof obj !== 'object') return '';
  return normalizarCaseType([obj.status, obj.substatus, obj.statusId,
    obj.failureStatus, obj.failureSubstatus, obj.caseType, obj.type,
    obj.state, obj.result].filter(function (x) { return x != null; }).join(' '));
}
function statusPacoteExcluido(txt, agrupado, opcoes) {
  if (!txt) return false;
  if (/DELIVERED|SUCCESS|COMPLETED|RESOLVED/.test(txt) &&
      !/NOT_DELIVERED|UNDELIVERED/.test(txt)) return true;
  if (/TRANSFER|AMBULANCE/.test(txt)) return true;
  if (/CANCEL/.test(txt)) {
    /* Cancelado so entra se o detalhe agrupado da parada ja e um
       cancelado nao reversivel incluivel (regra v24/v27) ou envio
       cancelado; reversivel cancelado continua fora. */
    if (agrupado && incluirCancelados(opcoes) &&
        detalheCanceladoIncluivelIds(agrupado)) return false;
    if (agrupado && detalheEnvioCancelado(agrupado)) return false;
    return true;
  }
  return false;
}
function statusPacoteFalha(txt) {
  return /NOT_DELIVERED|UNDELIVERED|FAILED|FAILURE|MISSING|PNR|LOST|NOT_RECEIVED|ABSENT|CLOSED|REJECT|REFUS|DAMAGED|BAD_ADDRESS|INACCESSIBLE|KEYWORD|BLOCKED|UNVISITED|MOVED|MISSROUT|ROBBERY|THEFT|FRAUD|CANCEL/.test(txt || '');
}
function idsUnicosDetalhes(dets) {
  var v = {};
  (dets || []).forEach(function (d) { if (d && d.pacote) v[String(d.pacote)] = true; });
  return v;
}
function rotaPrecisaCompletarIds(dets, rota) {
  var painel = Number(rota && (rota.falhasPainel != null ? rota.falhasPainel : rota.falhas)) || 0;
  if (!painel) return false;
  if (Object.keys(idsUnicosDetalhes(dets)).length < painel) return true;
  return (dets || []).some(function (d) {
    return Number(d.packages) > 1 && (Number(d.quantidade) || 1) > 1;
  });
}
function completarIdsDetalheCompleto(dets, json, rota, opcoes) {
  var diag = { tentou: true, adicionados: 0, candidatos: 0,
    stops: json && Array.isArray(json.stops) ? json.stops.length : 0,
    related: json && Array.isArray(json.relatedEntities) ? json.relatedEntities.length : 0,
    chavesTransportUnits: [], relatedStatus: [] };
  if (!json || !Array.isArray(json.stops)) return diag;
  var painel = Number(rota && (rota.falhasPainel != null ? rota.falhasPainel : rota.falhas)) || 0;
  var existentes = idsUnicosDetalhes(dets);
  var faltam = painel ? painel - Object.keys(existentes).length : 0;
  if (faltam <= 0) return diag;

  var relPorId = {}, relStatus = {};
  (json.relatedEntities || []).forEach(function (e) {
    if (!e || typeof e !== 'object') return;
    var st = [e.status, e.substatus].filter(Boolean).join('/');
    if (st && /^[A-Za-z0-9_.:\/-]{1,80}$/.test(st)) relStatus[st] = true;
    [e.receiver_info && e.receiver_info.shipment_id, e.shipment_id,
     e.shipmentId, e.id].forEach(function (v) {
      var id = idPacoteLongo(v);
      if (id && !relPorId[id]) relPorId[id] = e;
    });
  });
  diag.relatedStatus = Object.keys(relStatus).sort().slice(0, 30);
  diag.relBusinessClosed = (json.relatedEntities||[]).filter(function(e){return /BUSINESS_CLOSED/.test(textoStatusPacote(e));}).length;

  var chavesTU = {}, candidatos = [], vistosCand = {}, diagTU = {receiver:[],related:[],front:{},toc:{},status:{}};
  function registrarCandidato(id, ctx, obj) {
    if (!id) return;
    if (existentes[id]) {
      if (/BUSINESS_CLOSED/.test(textoStatusPacote(obj)))
        (dets||[]).forEach(function(d){ if(String(d.pacote)===id && d.motivo==='Cliente ausente') d.motivo='Negócio fechado'; });
      return;
    }
    if (vistosCand[id]) {
      /* v47: mesmo ID primeiro veio delivered, depois business_closed;
         funde status pra nao perder falha. */
      var ja = candidatos.filter(function(c){return c.id===id;})[0];
      if (ja) ja.statusTxt = (ja.statusTxt + ' ' + textoStatusPacote(obj)).trim();
      return;
    }
    vistosCand[id] = true;
    candidatos.push({ id: id, parada: ctx.parada, ordem: ctx.ordem,
      stopId: ctx.stopId, naoEntreguesParada: ctx.naoEntreguesParada,
      statusTxt: textoStatusPacote(obj) });
  }
  function percorrerTU(valor, ctx, profundidade) {
    if (valor == null || profundidade > 8) return;
    if (typeof valor !== 'object') {
      registrarCandidato(idPacoteLongo(valor), ctx, null);
      return;
    }
    if (Array.isArray(valor)) {
      valor.forEach(function (item) { percorrerTU(item, ctx, profundidade + 1); });
      return;
    }
    Object.keys(valor).forEach(function (k) { chavesTU[k] = true; });
    if (valor.receiverInfo && typeof valor.receiverInfo==='object' && !diagTU.receiver.length) diagTU.receiver=Object.keys(valor.receiverInfo);
    if (valor.relatedEntity && typeof valor.relatedEntity==='object' && !diagTU.related.length) diagTU.related=Object.keys(valor.relatedEntity);
    ['frontStatus','tocCaseStatus','status','substatus'].forEach(function(k){ var v=valor[k]; if(v!=null && /^[A-Za-z0-9_.:\/-]{1,60}$/.test(String(v))) diagTU[k==='frontStatus'?'front':k==='tocCaseStatus'?'toc':'status'][k+'='+v]=true; });
    var id = idPacoteLongo(valor.shipmentId) || idPacoteLongo(valor.shipment_id) ||
      idPacoteLongo(valor.packageId) || idPacoteLongo(valor.id);
    if (id) registrarCandidato(id, ctx, valor);
    /* v45 ambulancia: relBCunique=6, resto ID esta no receiverInfo/
       relatedEntity da TU (pulados na travessia). Registra shipment. */
    [valor.receiverInfo, valor.receiver_info, valor.relatedEntity].forEach(function (sub) {
      if (!sub || typeof sub !== 'object') return;
      var sid = idPacoteLongo(sub.shipment_id) || idPacoteLongo(sub.shipmentId) ||
        idPacoteLongo(sub.id);
      if (sid) registrarCandidato(sid, ctx, valor);
    });
    Object.keys(valor).forEach(function (k) {
      if (/address|receiver|name|phone|document|message|latitude|longitude/i.test(k)) return;
      var v = valor[k];
      if (v && typeof v === 'object') percorrerTU(v, ctx, profundidade + 1);
    });
  }
  json.stops.forEach(function (stop) {
    if (!stop || typeof stop !== 'object') return;
    var seq = parseParada(stop.sequence);
    var naoEnt = Number(stop.notDeliveredShipments) || 0;
    (stop.orders || []).forEach(function (ordem) {
      if (!ordem || typeof ordem !== 'object') return;
      percorrerTU(ordem.transportUnits, { parada: seq,
        ordem: ordem.letter != null ? String(ordem.letter) : '',
        stopId: stop.id != null ? String(stop.id) : null,
        naoEntreguesParada: naoEnt }, 0);
    });
    /* transportUnits tambem pode vir direto na parada. */
    if (stop.transportUnits) percorrerTU(stop.transportUnits,
      { parada: seq, ordem: '', stopId: stop.id != null ? String(stop.id) : null,
        naoEntreguesParada: naoEnt }, 0);
  });
  /* v40 ambulancia: TU.id nao e shipment; relatedEntities traz
     shipment_id direto. Registra tambem por related. */
  Object.keys(relPorId).forEach(function (id) {
    registrarCandidato(id, { parada: null, ordem: '', stopId: null,
      naoEntreguesParada: 0 }, relPorId[id]);
  });
  diag.chavesTransportUnits = Object.keys(chavesTU).sort().slice(0, 60);
  diag.candidatos = candidatos.length;
  diag.relBCids = {}; diag.relBCsemId = 0;
  (json.relatedEntities||[]).forEach(function(e){ if(!/BUSINESS_CLOSED/.test(textoStatusPacote(e)))return;
    var i=idPacoteLongo(e.receiver_info&&e.receiver_info.shipment_id)||idPacoteLongo(e.shipment_id)||idPacoteLongo(e.shipmentId)||idPacoteLongo(e.id);
    if(i)diag.relBCids[i]=true; else diag.relBCsemId++; });
  diag.relBCunique = Object.keys(diag.relBCids).length;
  diag.tuBCids={}; diag.tuBCsem=0;
  var contIds={}; dets.forEach(function(d){ if(d.pacote) contIds[d.pacote]=(contIds[d.pacote]||0)+1; });
  diag.idsRepetidos=Object.keys(contIds).filter(function(k){return contIds[k]>1;}).length;
  diag.linhasRepetidas=Object.keys(contIds).reduce(function(a,k){return a+Math.max(0,contIds[k]-1);},0);
  candidatos.forEach(function(c){ if(/BUSINESS_CLOSED/.test(c.statusTxt)) diag.tuBCids[c.id]=true; });
  diag.tuBCunique=Object.keys(diag.tuBCids).length;
  diag.diagTU = diagTU; diag.candBusinessClosed = candidatos.filter(function(c){return /BUSINESS_CLOSED/.test(c.statusTxt+' '+textoStatusPacote(relPorId[c.id]));}).length;

  function agrupadoDe(cand) {
    var mesmaParada = (dets || []).filter(function (d) {
      return d.parada != null && cand.parada != null && d.parada === cand.parada &&
        (!cand.stopId || !d.stopId || String(d.stopId) === String(cand.stopId));
    });
    if (!mesmaParada.length) return null;
    var mesmaOrdem = mesmaParada.filter(function (d) {
      return cand.ordem && d.ordem && String(d.ordem).toUpperCase() ===
        String(cand.ordem).toUpperCase();
    });
    var pool = mesmaOrdem.length ? mesmaOrdem : mesmaParada;
    /* Prefere agrupado com packages>quantidade de IDs ja conhecidos. */
    pool.sort(function (a, b) {
      return (Number(b.packages) || 0) - (Number(a.packages) || 0);
    });
    return pool[0];
  }
  /* IDs ja conhecidos por parada, pra teto packages do agrupado. */
  var idsPorParada = {};
  (dets || []).forEach(function (d) {
    if (d.pacote && d.parada != null)
      idsPorParada[d.parada] = (idsPorParada[d.parada] || 0) + 1;
  });
  var adicionadosPorAgrupado = [];
  /* v37 ambulancia/manual (Bruno 28/12): detalhe sem parada e sem
     shipmentId (tracinho) - ID esta no detalhe completo com
     related on_route/business_closed. Preenche o proprio detalhe
     casando substatus/motivo, sem criar detalhe novo. */
  var slotsManuais = (dets || []).filter(function (d) { return !d.pacote; });
  candidatos = candidatos.filter(function (cand) {
    if (diag.adicionados >= faltam || !slotsManuais.length) return true;
    var rel = relPorId[cand.id];
    var txt = (cand.statusTxt + ' ' + textoStatusPacote(rel)).trim();
    if (statusPacoteExcluido(txt, null, opcoes) && !/BUSINESS_CLOSED|BUYER_ABSENT/.test(txt)) return true;
    var idx = -1;
    for (var i = 0; i < slotsManuais.length; i++) {
      var slot = slotsManuais[i];
      var sub = normalizarCaseType(slot.failureSubstatus || slot.caseType || '');
      if ((sub && txt.indexOf(sub) >= 0) ||
          (slot.motivo === 'Negócio fechado' && /BUSINESS_CLOSED/.test(txt)) ||
          (slot.motivo === 'Cliente ausente' && /BUYER_ABSENT|ABSENT/.test(txt))) { idx = i; break; }
    }
    if (idx < 0) return true;
    var alvo = slotsManuais.splice(idx, 1)[0];
    alvo.pacote = cand.id;
    alvo.completoV36 = true;
    existentes[cand.id] = true;
    diag.adicionados++;
    return false;
  });
  /* v39 ambulancia: detalhes duplicam 7 IDs (14 de 14 exibidos,
     matriz so 7) e faltam IDs do painel sem detalhe-slot. Related
     com substatus de falha vira detalhe novo ate fechar painel. */
  /* v43: relBC=16 mas candBC=0 (Bruno 28/12): ID do related nao
     casa candidato TU. Cria detalhe direto do relatedEntities. */
  (json.relatedEntities || []).forEach(function (e) {
    if (diag.adicionados >= faltam || !e) return;
    var txtE = textoStatusPacote(e);
    var motivoE = /BUSINESS_CLOSED/.test(txtE) ? 'Negócio fechado'
      : /BUYER_ABSENT/.test(txtE) ? 'Cliente ausente' : null;
    if (!motivoE) return;
    var idE = idPacoteLongo(e.receiver_info && e.receiver_info.shipment_id) ||
      idPacoteLongo(e.shipment_id) || idPacoteLongo(e.shipmentId) ||
      idPacoteLongo(e.id);
    if (!idE || existentes[idE]) return;
    dets.push({ parada: null, ordem: '', pacote: idE, motivo: motivoE,
      quantidade: 1, packages: 1, completoV36: true });
    existentes[idE] = true;
    diag.adicionados++;
  });
  /* v51: BC esta em objeto aninhado, nao no candidato. Varre json
     inteiro atras de objeto business_closed com shipment_id perto. */
  (function varrerBC(valor, prof) {
    if (!valor || typeof valor !== 'object' || prof > 10 || diag.adicionados >= faltam) return;
    if (Array.isArray(valor)) { valor.forEach(function(v){ varrerBC(v, prof+1); }); return; }
    if (/BUSINESS_CLOSED/.test(textoStatusPacote(valor))) {
      var ids = [];
      [valor, valor.receiverInfo, valor.receiver_info, valor.relatedEntity].forEach(function(o){
        if (!o || typeof o !== 'object') return;
        [o.shipment_id, o.shipmentId, o.packageId].forEach(function(v){
          var i = idPacoteLongo(v); if (i) ids.push(i);
        });
      });
      ids.forEach(function(idE){
        var relE = relPorId[idE];
        if (relE && /DELIVERED/.test(textoStatusPacote(relE)) && !/BUSINESS_CLOSED/.test(textoStatusPacote(relE))) return;
        if (diag.adicionados >= faltam || existentes[idE]) return;
        dets.push({ parada: null, ordem: '', pacote: idE, motivo: 'Negócio fechado',
          quantidade: 1, packages: 1, completoV36: true });
        existentes[idE] = true; diag.adicionados++;
      });
    }
    Object.keys(valor).forEach(function(k){
      if (/address|receiver_name|street|phone|document|message|latitude|longitude/i.test(k)) return;
      varrerBC(valor[k], prof+1);
    });
  })(json, 0);
  candidatos = candidatos.filter(function (cand) {
    if (diag.adicionados >= faltam) return true;
    var rel = relPorId[cand.id];
    var txt = (cand.statusTxt + ' ' + textoStatusPacote(rel)).trim();
    var motivo = /BUSINESS_CLOSED/.test(txt) ? 'Negócio fechado'
      : /BUYER_ABSENT/.test(txt) ? 'Cliente ausente' : null;
    if (!motivo) return true;
    dets.push({ parada: cand.parada, ordem: cand.ordem, pacote: cand.id,
      motivo: motivo, quantidade: 1, packages: 1, completoV36: true });
    existentes[cand.id] = true;
    diag.adicionados++;
    return false;
  });
  candidatos.forEach(function (cand) {
    if (diag.adicionados >= faltam) return;
    var rel = relPorId[cand.id];
    var txt = (cand.statusTxt + ' ' + textoStatusPacote(rel)).trim();
    var agrupado = agrupadoDe(cand);
    if (statusPacoteExcluido(txt, agrupado, opcoes)) return;
    var falhaExplicita = statusPacoteFalha(txt);
    if (!falhaExplicita) {
      /* Sem status de falha: so entra se a parada tem insucesso
         agrupado com packages alem dos IDs conhecidos (Q12 P22:
         9 pacotes, 1 ID) e a parada registra nao entregues. */
      if (!agrupado || !(Number(agrupado.packages) > 1)) return;
      if (cand.naoEntreguesParada != null && cand.naoEntreguesParada <= 0 &&
          !(Number(agrupado.packages) > (idsPorParada[cand.parada] || 0))) return;
      if (/PENDING|ON_ROUTE|IN_TRANSIT|OUT_FOR_DELIVERY/.test(txt)) return;
    }
    if (agrupado && Number(agrupado.packages) > 1 &&
        (idsPorParada[cand.parada] || 0) >= Number(agrupado.packages) &&
        !falhaExplicita) return;
    var novo;
    if (agrupado) {
      novo = {};
      Object.keys(agrupado).forEach(function (k) { novo[k] = agrupado[k]; });
      novo.pacote = cand.id;
      novo.quantidade = 1;
      novo.packages = 1;
      novo.tocPackages = 1;
      novo.caseId = null;
      novo.completoV36 = true;
      adicionadosPorAgrupado.push(agrupado);
    } else {
      if (!falhaExplicita) return;
      novo = { parada: cand.parada, ordem: cand.ordem, stopId: cand.stopId,
        pacote: cand.id, motivo: motivoDeCaseType(txt.split(' ')[0]),
        caseType: '', statusId: '', caseId: null, quantidade: 1,
        motivoColeta: '', failureStatus: '', failureSubstatus: '',
        deliveryPreference: '', packages: 1, tocPackages: 1,
        hasTocCase: null, isPickup: null, hasRetrySuggestion: null,
        extras: {}, completoV36: true };
    }
    dets.push(novo);
    existentes[cand.id] = true;
    if (cand.parada != null)
      idsPorParada[cand.parada] = (idsPorParada[cand.parada] || 0) + 1;
    diag.adicionados++;
  });
  /* Agrupado que representava N pacotes vira 1 por ID completado:
     quantidade total nao muda (9 = 1 agrupado + 8 novos). */
  adicionadosPorAgrupado.forEach(function (ag) {
    if ((Number(ag.quantidade) || 1) > 1) ag.quantidade -= 1;
  });
  dets.sort(function (a, b) {
    var pa = a.parada == null ? 9999 : a.parada, pb = b.parada == null ? 9999 : b.parada;
    return pa - pb || String(a.pacote || '').localeCompare(String(b.pacote || ''));
  });
  if (dets.diagnostico) {
    dets.diagnostico.completoV36 = diag;
    dets.diagnostico.quantidade = somaQuantidadeDetalhes(dets);
    dets.diagnostico.mantidos = dets.length;
  }
  return diag;
}

function diagnosticoDetalhes(rotas, captura) {
  var linhas = ['Diagnóstico dos detalhes por rota (sem token):'];
  if (captura && captura.capturado) {
    linhas.push('failedRoutesTab capturado da página: ' +
      (captura.valor == null ? '(omitido)' : valorDiag(captura.valor)) +
      ' — replay usa esse valor.');
  } else {
    linhas.push('failedRoutesTab capturado da página: (não capturado — ' +
      'abra uma rota com insucesso durante a captura; usando variantes de reserva).');
  }
  (rotas || []).filter(function (r) {
    return r.falhas > 0 || (r.falhasPainel || 0) > 0 || r.detalheDiag;
  }).forEach(function (r) {
    var d = r.detalheDiag || {};
    var tent = (d.tentativas || []).map(function (t) {
      return 'failedRoutesTab=' + t.aba + ' -> HTTP ' + (t.status == null ? 'erro' : t.status) +
        ', brutos ' + (t.brutos == null ? '?' : t.brutos) +
        ', mantidos ' + (t.mantidos == null ? '?' : t.mantidos) +
        ', qtd ' + (t.quantidade == null ? '?' : t.quantidade) +
        ', semCaseType ' + (t.semCaseType || 0) +
        ', reais ' + (t.reais || 0) +
        (t.excedentes ? ', excedentes ' + t.excedentes +
          ' (qtd ' + (t.excedentesQuantidade || 0) + ')' : '') +
        (t.erro ? ' (' + t.erro + ')' : '');
    }).join(' | ');
    var diagDetalhes = d.detalhesDiag || (r.detalhes && r.detalhes.diagnostico) || {};
    linhas.push('- ' + (r.cluster || 'sem cluster') +
      ': insucessos painel ' + valorDiag(r.falhasPainel != null ? r.falhasPainel : r.falhas) +
      ', exibidos ' + falhasExibidasDe(r) +
      ', counters total=' + valorDiag(r.total) +
      ' delivered=' + valorDiag(r.entregues) +
      ' notDelivered=' + valorDiag(r.naoEntregues) +
      ' pending=' + valorDiag(r.pendentes) +
      ' fromRoutes=' + valorDiag(r.fromRoutes) +
      ' toRoutes=' + valorDiag(r.toRoutes) +
      ', failedPackages=' + valorDiag(r.failedPackages) +
      ', hasAmbulance=' + valorDiag(r.hasAmbulance) +
      ', isUnplannedRoute=' + valorDiag(r.isUnplannedRoute != null ? r.isUnplannedRoute : r.ambulancia) +
      (diagDetalhes.quantidadeReconciliada ? ', reconciliados ' +
        diagDetalhes.quantidadeReconciliada : '') +
      ', transferidosExcluidos ' + (diagDetalhes.transferidosExcluidos || 0) +
      ', canceladosExcluidos ' + (diagDetalhes.canceladosExcluidos || 0) +
      (diagDetalhes.canceladosIncluidos ? ', canceladosIncluidos ' +
        diagDetalhes.canceladosIncluidos : '') +
      ', detalhes ' + (r.detalhes ? r.detalhes.length : 0) +
      ', qtd ' + somaQuantidadeDetalhes(r.detalhes) +
      (diagDetalhes.excedentes ? ', excedentes ' + diagDetalhes.excedentes +
        ' (qtd ' + (diagDetalhes.excedentesQuantidade || 0) + ')' : '') +
      (diagDetalhes.completoV36 ? ', completoV36 adicionados=' +
        diagDetalhes.completoV36.adicionados + ' candidatos=' +
        diagDetalhes.completoV36.candidatos + ' stops=' +
        diagDetalhes.completoV36.stops + ' related=' +
        diagDetalhes.completoV36.related + ' relBC=' + (diagDetalhes.completoV36.relBusinessClosed||0) + ' candBC=' + (diagDetalhes.completoV36.candBusinessClosed||0) + ' relBCunique=' + (diagDetalhes.completoV36.relBCunique||0) + ' relBCsemId=' + (diagDetalhes.completoV36.relBCsemId||0) + ' tuBCunique='+(diagDetalhes.completoV36.tuBCunique||0)+' idsRepetidos='+(diagDetalhes.completoV36.idsRepetidos||0)+' linhasRepetidas='+(diagDetalhes.completoV36.linhasRepetidas||0)+(((diagDetalhes.completoV36.idsRepetidos||0)>0||(diagDetalhes.completoV36.relBusinessClosed||0)>(diagDetalhes.completoV36.relBCunique||0))?' AVISO=IDs repetidos no painel, conferir rota':'')+' tuReceiver=['+((diagDetalhes.completoV36.diagTU||{}).receiver||[]).join(',')+'] tuRelated=['+((diagDetalhes.completoV36.diagTU||{}).related||[]).join(',')+'] tuFront=['+Object.keys((diagDetalhes.completoV36.diagTU||{}).front||{}).join(',')+'] tuToc=['+Object.keys((diagDetalhes.completoV36.diagTU||{}).toc||{}).join(',')+'] tuStatus=['+Object.keys((diagDetalhes.completoV36.diagTU||{}).status||{}).join(',')+']' +
        ' chavesTU=[' + (diagDetalhes.completoV36.chavesTransportUnits || []).join(',') + ']' +
        ' relatedStatus=[' + (diagDetalhes.completoV36.relatedStatus || []).join(',') + ']' : '') +
      (d.escolhida != null ? ', escolhida failedRoutesTab=' + d.escolhida : '') +
      (tent ? '; tentativas: ' + tent : '; sem tentativa registrada') +
      (d.erro ? '; erro: ' + d.erro : ''));
    (diagDetalhes.detalhes || []).forEach(function (x) {
      linhas.push('  - ' + valorDiag(x.cluster || r.cluster || 'sem cluster') +
        ' | stop=' + valorDiag(x.stop) +
        ' | caseType=' + valorDiag(x.caseType) +
        ' | statusId=' + valorDiag(x.statusId) +
        ' | hasTocCase=' + valorDiag(x.hasTocCase) +
        ' | tocPackages=' + valorDiag(x.tocPackages) +
        ' | packages=' + valorDiag(x.packages) +
        ' | isPickup=' + valorDiag(x.isPickup) +
        ' | hasRetrySuggestion=' + valorDiag(x.hasRetrySuggestion) +
        ' | failureStatus=' + valorDiag(x.failureStatus) +
        ' | failureSubstatus=' + valorDiag(x.failureSubstatus) +
        ' | deliveryPreference=' + valorDiag(x.deliveryPreference) +
        ' | extras=' + (Object.keys(x.extras || {}).map(function (k) {
          return k + '=' + valorDiag(x.extras[k]);
        }).join(',') || '-') +
        ' | resultado=' + valorDiag(x.resultado));
    });
  });
  return linhas.join('\n');
}

/* ================= lista do dia (cluster curto) ================= */
function parseLista(txt) {
  var itens = String(txt || '').split(/[\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  var out = [];
  itens.forEach(function (item) {
    var partes = item.split(/\s+/).filter(Boolean);
    if (partes.length > 1 && partes.every(function (p) {
      return /^(?:H-)?>?[A-Za-z]{1,3}-?[A-Za-z]?\d{1,2}(?:_(?:AM|PM|SD)\d?)?$/i.test(p);
    })) partes.forEach(function (p) { out.push(p); });
    else out.push(item);
  });
  return out;
}
function clusterCurto(cluster) {
  return String(cluster || '').replace(/^>/, '').toUpperCase().replace(/_(AM|PM|SD)\d?$/, '');
}
function casaItem(rota, item) {
  var it = String(item || '').trim();
  if (!it) return false;
  if (/^#?\d{6,}$/.test(it)) return String(rota.id) === it.replace(/^#/, '');
  var curto = it.replace(/^H-/i, '').replace(/^>/, '').toUpperCase();
  if (/^[A-Z]{1,3}-?[A-Z]?\d{1,2}(_(AM|PM|SD)\d?)?$/.test(curto)) {
    var alvo = curto.replace(/_(AM|PM|SD)\d?$/, '');
    return clusterCurto(rota.cluster) === alvo &&
      (!/_(AM|PM|SD)/.test(curto) || String(rota.cluster).toUpperCase().indexOf(curto) >= 0);
  }
  return normTxt(rota.nome).indexOf(normTxt(it)) >= 0;
}
function filtrarLista(rotas, lista) {
  if (!lista.length) return { rotas: rotas.slice(), faltando: [] };
  var escolhidas = [], faltando = [], usadas = {};
  lista.forEach(function (item) {
    var achou = rotas.filter(function (r) { return casaItem(r, item) && !usadas[r.id || r.cluster]; });
    if (!achou.length) { faltando.push(item); return; }
    achou.forEach(function (r) { usadas[r.id || r.cluster] = true; escolhidas.push(r); });
  });
  return { rotas: escolhidas, faltando: faltando };
}

/* ================= geradores (modelos do Bruno) ================= */
var REVERSIVEIS = { 'Cliente ausente': 'Ausente', 'Negócio fechado': 'Comércio Fechado',
  'Endereço incompleto/incorreto': 'Endereço Incorreto' };
var CURTO = { 'Avariado': 'Avariado', 'Faltante': 'Faltante', 'Recusado': 'Recusado',
  'Área inacessível': 'Área inacessível', 'Palavra-chave incorreta': 'Palavra-chave incorreta',
  'Pacote de outra área': 'Outra área', 'Endereço não visitado': 'Não visitado',
  'O comprador mudou de endereço': 'Mudou de endereço', 'Tentativa de roubo': 'Tentativa de roubo',
  'Suspenso por fraude': 'Suspenso por fraude' };

function rotulosParadas(detalhes) {
  var cont = {}, visto = {};
  (detalhes || []).forEach(function (d) {
    if (d.parada != null) cont[d.parada] = (cont[d.parada] || 0) + 1;
  });
  function letra(n) {
    var out = '';
    n++;
    while (n > 0) { n--; out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26); }
    return out;
  }
  return (detalhes || []).map(function (d) {
    if (d.parada == null) return 'Parada Manual ';
    var base = 'P' + dois(d.parada);
    if (cont[d.parada] < 2) return base + ' ';
    var i = visto[d.parada] || 0;
    visto[d.parada] = i + 1;
    return base + '(' + letra(i) + ') ';
  });
}

/* ===== reporte anterior de motoristas: reversivel que sumiu = revertido ===== */
var MOTIVO_BASE_ANTERIOR = {
  'ausente': 'Cliente ausente', 'cliente ausente': 'Cliente ausente',
  'comercio fechado': 'Negócio fechado', 'negocio fechado': 'Negócio fechado',
  'endereco incorreto': 'Endereço incompleto/incorreto',
  'endereco incompleto/incorreto': 'Endereço incompleto/incorreto'
};
function parseReporteAnterior(txt) {
  var blocos = [], atual = null;
  String(txt || '').split(/\r?\n/).forEach(function (linhaBruta) {
    var linha = linhaBruta.trim();
    var cab = linha.match(/^\*?\s*\*?\s*(.+?)\s+([A-Za-z]{1,3}-?[A-Za-z]?\d{1,2}_(?:AM|PM|SD)\d?|Rota n[ãa]o planejada)\*?\s*$/i);
    if (cab && !/^(Reporte|Respons|Situa)/i.test(cab[1])) {
      atual = { nome: cab[1].replace(/\*/g, '').trim(),
        cluster: /planejada/i.test(cab[2]) ? null : cab[2].replace(/^>/, '').toUpperCase(),
        detalhes: [] };
      blocos.push(atual);
      return;
    }
    if (!atual) return;
    var det = linha.match(/^(?:P(\d+)(?:\([A-Za-z]+\))?|Parada Manual)\s+(.+?)\.?\s*$/i);
    if (!det) return;
    var resto = det[2];
    var qtdM = resto.match(/\((\d+)\s+pacotes?\)/i);
    var nomeMotivo = resto.split(':')[0].replace(/\(\d+\s+pacotes?\)/i, '').trim();
    var motivo = MOTIVO_BASE_ANTERIOR[normTxt(nomeMotivo)];
    if (!motivo) return; /* so reversiveis interessam pro revertido */
    var posDoisPontos = resto.indexOf(':');
    var descricao = posDoisPontos >= 0 ? resto.slice(posDoisPontos + 1).trim() : '';
    descricao = descricao.replace(/\(\d+\s+pacotes?\)\s*\.?\s*$/i, '').replace(/\.+\s*$/, '').trim();
    var descricaoManual = descricao &&
      !/^(aguardando retorno|sem retorno|revertido)$/i.test(descricao) ? descricao : '';
    atual.detalhes.push({ parada: det[1] == null ? null : Number(det[1]), motivo: motivo,
      quantidade: qtdM ? Number(qtdM[1]) : 1, descricaoManual: descricaoManual,
      jaRevertido: /revertido/i.test(resto) });
  });
  return blocos;
}
function ehReporteAnterior(txt) {
  var t = String(txt || '');
  if (/Motoristas\/Rota/i.test(t) || /Situa[çc][ãa]o\s*:/i.test(t)) return true;
  return /(?:^|\n)\s*(?:P\d+(?:\([A-Za-z]+\))?|Parada Manual)\s+\S+/i.test(t) &&
    parseReporteAnterior(t).length > 0;
}
/* Campo unico de Motoristas: aceita lista de clusters OU o reporte
   anterior colado. Se for reporte, clusters/nomes vem dele e o texto
   segue como anterior pros revertidos. */
function interpretarListaMotoristas(txt) {
  if (!ehReporteAnterior(txt))
    return { lista: parseLista(txt), anteriorTxt: '', ehReporte: false };
  var lista = [], vistos = {};
  function add(item) {
    var chave = String(item || '').replace(/^>/, '').toUpperCase();
    if (item && !vistos[chave]) { vistos[chave] = true; lista.push(item); }
  }
  parseReporteAnterior(txt).forEach(function (b) { add(b.cluster || b.nome); });
  /* Linhas extras fora dos blocos (ex.: nao atribuidas passadas depois):
     linha so de clusters, ou rotulada 'nao atribuidas: C7, D9'. */
  String(txt || '').split(/\r?\n/).forEach(function (linhaBruta) {
    var linha = linhaBruta.trim().replace(/^\*+|\*+$/g, '').trim();
    var rotulada = linha.match(/^(?:n[ãa]o\s+atribu[ií]d\w*|no\s*xpt|extras?)\s*[:\-]\s*(.+)$/i);
    var alvo = rotulada ? rotulada[1] : linha;
    if (!rotulada && !/^[A-Za-z]{1,3}-?[A-Za-z]?\d{1,2}(?:_(?:AM|PM|SD)\d?)?(?:\s*[,;\s]\s*[A-Za-z]{1,3}-?[A-Za-z]?\d{1,2}(?:_(?:AM|PM|SD)\d?)?)*$/.test(alvo)) return;
    alvo.split(/[,;\s]+/).filter(Boolean).forEach(function (tok) {
      if (/^(?:H-)?>?[A-Za-z]{1,3}-?[A-Za-z]?\d{1,2}(?:_(?:AM|PM|SD)\d?)?$/i.test(tok)) add(tok.toUpperCase());
    });
  });
  return { lista: lista, anteriorTxt: String(txt || ''), ehReporte: true };
}
function diagnosticoColeta(rotas, pedidos, sel) {
  pedidos = pedidos || []; sel = sel || { rotas: [], faltando: [] };
  var linhas = ['Diagnóstico da coleta (Motoristas):',
    '- pedidos: ' + (pedidos.length ? pedidos.join(', ') : '(lista vazia)'),
    '- encontrados: ' + (sel.rotas.length ? sel.rotas.map(function (r) {
        return r.cluster || r.nome || 'sem cluster'; }).join(', ') : '(nenhum)'),
    '- não encontrados: ' + (sel.faltando.length ? sel.faltando.join(', ') : '(nenhum)'),
    '- rotas capturadas da página: ' +
      ((rotas && rotas.coletaDiag && rotas.coletaDiag.capturadasPagina != null)
        ? rotas.coletaDiag.capturadasPagina : 0) +
      ((rotas && rotas.coletaDiag && rotas.coletaDiag.clustersPagina &&
        rotas.coletaDiag.clustersPagina.length)
        ? ' (' + rotas.coletaDiag.clustersPagina.join(', ') + ')' : '') +
      '; adicionadas da página: ' +
      ((rotas && rotas.coletaDiag && rotas.coletaDiag.adicionadasPagina != null)
        ? rotas.coletaDiag.adicionadasPagina : 0),
    '- origem dos encontrados: ' + (sel.rotas.length ? sel.rotas.map(function (r) {
        return (r.cluster || r.nome || 'sem cluster') + '(' + (r.origem || 'replay') + ')';
      }).join(', ') : '(nenhum)'),
    '- total de rotas retornadas na coleta: ' +
      ((rotas && rotas.coletaDiag && rotas.coletaDiag.totalRetornadas != null)
        ? rotas.coletaDiag.totalRetornadas : (rotas || []).length) +
      ' (após filtro: ' + (rotas || []).length + ')' +
      (rotas && rotas.coletaDiag && rotas.coletaDiag.checkpoints
        ? '; internal_checkpoints: ' + rotas.coletaDiag.checkpoints : '')];
  if (rotas && rotas.coletaDiag && rotas.coletaDiag.aviso)
    linhas.push('- aviso da coleta: ' + rotas.coletaDiag.aviso);
  if (rotas && rotas.coletaDiag && rotas.coletaDiag.tentativas &&
      rotas.coletaDiag.tentativas.length)
    linhas.push(diagnosticoTentativasColeta(rotas.coletaDiag.tentativas));
  sel.faltando.forEach(function (item) {
    var curto = String(item).replace(/^H-/i, '').replace(/^>/, '').toUpperCase()
      .replace(/_(AM|PM|SD)\d?$/, '');
    var semelhantes = (rotas || []).filter(function (r) {
      var c = clusterCurto(r.cluster);
      return c && (c.charAt(0) === curto.charAt(0) || r.naoAtribuida || r.noXpt);
    }).slice(0, 20);
    linhas.push('- semelhantes a ' + item + ': ' + (semelhantes.length
      ? semelhantes.map(function (r) {
          return (r.cluster || 'sem cluster') + ' status=' + (r.status || '-') +
            ' checkpoint=' + (r.checkpoint || '-') +
            ' driver=' + (r.nome || '(sem motorista)') +
            ' carrier=' + (r.carrier || '(vazio)');
        }).join(' | ')
      : '(nenhuma rota semelhante retornou)'));
  });
  return linhas.join('\n');
}
function blocoAnteriorDe(rota, blocos) {
  var cluster = String(rota.cluster || '').replace(/^>/, '').toUpperCase();
  var porCluster = (blocos || []).filter(function (b) {
    return cluster && b.cluster === cluster;
  });
  if (porCluster.length) return porCluster[0];
  var nome = normTxt(primeiroSegundo(rota.nome || ''));
  if (!nome) return null;
  var porNome = (blocos || []).filter(function (b) {
    var bn = normTxt(b.nome);
    return bn && (nome.indexOf(bn) >= 0 || bn.indexOf(nome) >= 0);
  });
  return porNome.length ? porNome[0] : null;
}
/* Lista de exibicao: detalhes atuais + reversiveis do anterior que sumiram,
   marcados revertido, na ordem da parada. Nao contam no Insucessos. */
function detalhesComRevertidos(rota, blocosAnteriores) {
  var atuais = (rota.detalhes || []).map(function (d) {
    var copia = {}; Object.keys(d).forEach(function (k) { copia[k] = d[k]; }); return copia;
  });
  var bloco = blocoAnteriorDe(rota, blocosAnteriores);
  if (!bloco || !bloco.detalhes.length) return atuais;
  /* Descricao manual (retorno do cliente) segue a mesma ocorrencia:
     P21(B) continua na segunda P21 Ausente, nao na primeira. */
  var ocorrenciaAnterior = {}, atuaisPorChave = {};
  atuais.forEach(function (d) {
    if (!REVERSIVEIS[d.motivo]) return;
    var k = (d.parada == null ? 'manual' : d.parada) + '|' + d.motivo;
    (atuaisPorChave[k] = atuaisPorChave[k] || []).push(d);
  });
  bloco.detalhes.forEach(function (d) {
    var k = (d.parada == null ? 'manual' : d.parada) + '|' + d.motivo;
    var idx = ocorrenciaAnterior[k] || 0;
    ocorrenciaAnterior[k] = idx + 1;
    if (d.descricaoManual && !d.jaRevertido && atuaisPorChave[k] && atuaisPorChave[k][idx])
      atuaisPorChave[k][idx].descricaoManual = d.descricaoManual;
  });
  var restantes = {};
  atuais.forEach(function (d) {
    if (!REVERSIVEIS[d.motivo]) return;
    var k = (d.parada == null ? 'manual' : d.parada) + '|' + d.motivo;
    restantes[k] = (restantes[k] || 0) + 1;
  });
  var revertidos = [];
  bloco.detalhes.forEach(function (d) {
    var k = (d.parada == null ? 'manual' : d.parada) + '|' + d.motivo;
    if (!d.jaRevertido && restantes[k] > 0) { restantes[k]--; return; }
    revertidos.push({ parada: d.parada, motivo: d.motivo,
      quantidade: d.quantidade || 1, revertido: true });
  });
  if (!revertidos.length) return atuais;
  var todos = atuais.concat(revertidos);
  return todos.map(function (d, i) { return { d: d, i: i }; }).sort(function (a, b) {
    var pa = a.d.parada == null ? Infinity : a.d.parada;
    var pb = b.d.parada == null ? Infinity : b.d.parada;
    return pa - pb || a.i - b.i;
  }).map(function (x) { return x.d; });
}

function gerarMotoristas(rotas, estacao, responsavel, anteriorTxt) {
  var blocosAnteriores = parseReporteAnterior(anteriorTxt);
  var titulo = estacao === 'SPR9' ? 'EPR10' : estacao === 'SPR2' ? 'EPR14' : estacao;
  var ordenadas = rotas.slice().sort(function (a, b) {
    function grupo(r) { return r.naoAtribuida ? 1.5 : ((falhasExibidasDe(r) > 0 && !r.finalizada) ? 0 : (!r.finalizada ? 1 : 2)); }
    return grupo(a) - grupo(b);
  });
  var todosFin = ordenadas.length && ordenadas.every(function (r) { return r.finalizada && !r.naoAtribuida; });
  var out = [(todosFin ? 'Reporte Final *' + titulo + '*' : 'Reporte *' + titulo + '*'),
    ' 🗓️ *' + hoje() + '*',
    'Responsável Monitoramento: 👨🏻‍💻*' + (responsavel || 'Bruno') + '*', ''];
  ordenadas.forEach(function (r, idx) {
    out.push('🚘 Motoristas/Rota');
    out.push('* *' + (r.nome ? primeiroSegundo(r.nome) : 'Sem motorista') + ' ' +
      (r.cluster || 'Rota não planejada') + '*');
    out.push('');
    out.push('📊 Situação: *_`' + (r.naoAtribuida ? 'Não Atribuído (No XPT)'
      : (r.finalizada ? 'Finalizado' : 'Em Andamento')) + '`_*');
    out.push('');
    out.push('* Entregues: ' + dois(r.entregues));
    out.push('* Pendentes: ' + dois(r.pendentes));
    out.push('* Insucessos: ' + dois(falhasExibidasDe(r)));
    var detalhesExib = detalhesComRevertidos(r, blocosAnteriores);
    if (detalhesExib.length) {
      out.push('');
      var rotulos = rotulosParadas(detalhesExib);
      detalhesExib.forEach(function (d, di) {
        var p = rotulos[di];
        var qtd = Number(d.quantidade) > 1 ? ' (' + Number(d.quantidade) + ' pacotes)' : '';
        if (d.motivo === 'Falha de Coleta') {
          var qc = Math.max(1, Math.round(Number(d.quantidade) || 1));
          out.push(p + 'Falha de Coleta (' + qc + (qc === 1 ? ' pacote)' : ' pacotes)') +
            (d.motivoColeta ? ': ' + d.motivoColeta : '') + '.');
        } else if (REVERSIVEIS[d.motivo])
          out.push(p + REVERSIVEIS[d.motivo] + ': ' +
            (d.revertido ? 'revertido' : (d.descricaoManual ||
              (r.finalizada ? 'sem retorno' : 'aguardando retorno'))) +
            (d.descricaoManual && !d.revertido ? '' : qtd) + '.');
        else out.push(p + (CURTO[d.motivo] || d.motivo) + qtd + '.');
      });
    }
    if (idx < ordenadas.length - 1) out.push('________________________________');
  });
  return out.join('\n');
}

var PLURAL = { 'Faltante': 'Faltantes', 'Cliente ausente': 'Clientes Ausentes',
  'Negócio fechado': 'Comércios Fechados', 'Recusado': 'Recusados', 'Avariado': 'Avariados',
  'Endereço incompleto/incorreto': 'Endereços Incorretos',
  'Palavra-chave incorreta': 'Palavras-chave Incorretas', 'Pacote de outra área': 'Outras Áreas',
  'Endereço não visitado': 'Não Visitados', 'Área inacessível': 'Áreas Inacessíveis',
  'O comprador mudou de endereço': 'Mudaram de Endereço', 'Tentativa de roubo': 'Tentativas de Roubo',
  'Suspenso por fraude': 'Suspensos por fraude' };
var SINGULAR_RANK = { 'Negócio fechado': 'Comércio Fechado', 'Cliente ausente': 'Cliente Ausente',
  'Endereço incompleto/incorreto': 'Endereço Incorreto',
  'Palavra-chave incorreta': 'Palavra-chave Incorreta', 'Pacote de outra área': 'Outra Área',
  'Endereço não visitado': 'Não Visitado', 'Área inacessível': 'Área Inacessível',
  'O comprador mudou de endereço': 'Mudou de Endereço' };
function gerarRanking(rotas, unidade) {
  var comDs = rotas.map(function (r) {
    return { r: r, ds: r.total ? r.entregues / r.total * 100 : null };
  }).sort(function (a, b) { return (b.ds == null ? -1 : b.ds) - (a.ds == null ? -1 : a.ds); });
  var out = ['Ranking DS', 'Unidade: ' + unidade, 'Data: ' + hoje(), ''];
  comDs.forEach(function (x) {
    var r = x.r;
    out.push('Rota - ' + (r.cluster || 'Rota não planejada'));
    out.push('Driver: ' + (r.nome || '(sem motorista)'));
    out.push('DS: ' + (x.ds == null ? '??%' : fmtPct(x.ds, x.ds % 1 === 0 ? 0 : 1)));
    if (r.detalhes.length) {
      var cont = {}, ordem = [];
      r.detalhes.forEach(function (d) {
        if (!cont[d.motivo]) { cont[d.motivo] = 0; ordem.push(d.motivo); }
        cont[d.motivo] += Number(d.quantidade) || 1;
      });
      out.push('Insucessos: ' + ordem.map(function (m) {
        var n = cont[m];
        return dois(n) + ' ' + (n === 1 ? (SINGULAR_RANK[m] || m) : (PLURAL[m] || m + 's'));
      }).join(', ') + '.');
    } else if (falhasExibidasDe(r) > 0) out.push('Insucessos: (detalhar os motivos)');
    out.push('');
  });
  return out.join('\n').trim();
}

function contagemDeDetalhes(rotas) {
  var cont = {};
  rotas.forEach(function (r) {
    r.detalhes.forEach(function (d) { cont[d.motivo] = (cont[d.motivo] || 0) + (Number(d.quantidade) || 1); });
  });
  return cont;
}
var MOTIVOS_SPR6 = ['Pacote de outra área', 'Não estava na agencia', 'Agencia fechada', 'Não coletado',
  'Endereço incompleto/incorreto', 'Palavra-chave incorreta', 'Negócio fechado', 'Cliente ausente',
  'Avariado', 'Recusado', 'Faltante', 'O comprador mudou de endereço', 'Área inacessível',
  'Suspenso por fraude', 'Suspenso por fraude', 'Endereço não visitado', 'Cancelamento'];
function gerarFinalSPR6(rotas, totais, estacaoFinal) {
  estacaoFinal = estacaoFinal || 'SPR6';
  var ds = totais.pacotes ? totais.entregues / totais.pacotes * 100 : 0;
  var pctF = totais.pacotes ? totais.falhas / totais.pacotes * 100 : 0;
  var cont = contagemDeDetalhes(rotas);
  var out = ['> REPORT FINAL DE ROTAS ' + estacaoFinal, '', '📊 Relatório de Performance e DS', '',
    '🚛 Transportadora: BRAVOX', '📅 Data: ' + hoje(), '',
    '📈 DS Final: *✅' + fmtPct(ds) + '*',
    '* Total de pacotes: *' + totais.pacotes + '*📦',
    '* Percentual de falhas de entregas: *' + fmtPct(pctF) + '*',
    '* Quantidade de falhas de entrega: *' + dois(totais.falhas) + '*',
    '* Total de rotas: *' + dois(totais.rotas) + '*',
    '* Total de no shows: *00*',
    '* Total de ambulâncias: *' + dois(totais.ambulancias) + '*', '',
    '🚨 Relatório por Motivos: 🚨'];
  var motivosFinal = MOTIVOS_SPR6.slice();
  if (estacaoFinal === 'SPR2') motivosFinal.splice(2, 0, 'O local estava fechado (Agência)');
  motivosFinal.forEach(function (m) {
    var v = cont[m] || 0;
    if (estacaoFinal === 'SPR2' && m === 'Recusado') out.push('* ' + m + ': ' + dois(v) + ' pacotes');
    else if (estacaoFinal === 'SPR2' && m === 'O comprador mudou de endereço') out.push('* ' + m + ': ' + v);
    else out.push('* ' + m + ': ' + dois(v));
  });
  Object.keys(cont).forEach(function (m) {
    if (motivosFinal.indexOf(m) < 0) out.push('* ' + m + ': ' + dois(cont[m]));
  });
  out.push('', '> 🎯 Performance DS e Justificativa por rotas', '');
  rotas.forEach(function (r) {
    var rds = r.total ? r.entregues / r.total * 100 : 0;
    if (estacaoFinal === 'SPR2')
      out.push('🪪 ' + (r.nome || '(sem motorista)') + ' ' + (r.cluster || 'Ambulância') +
        (r.id ? ' · ' + r.id : '') + ' *✅' + fmtPct(rds) + '*');
    else
      out.push('🪪' + (r.nome || '(sem motorista)') + ' · ' + (r.cluster || 'Rota não planejada') +
        (r.id ? ' · #' + r.id : '') + ' *✅' + fmtPct(rds) + '* ');
    r.detalhes.forEach(function (d) {
      if (d.pacote) out.push(d.pacote + ' - ' + d.motivo);
    });
    out.push('');
  });
  out.push('⚠️Observação: ', '📌');
  return out.join('\n');
}

var MOTIVOS_SMR1 = ['Endereço incompleto/incorreto', 'Palavra-chave incorreta', 'Negócio fechado',
  'Cliente ausente', 'Recusado', 'Avariado', 'Faltante', 'Endereço não visitado',
  'O comprador mudou de endereço', 'Pacote de outra área', 'Tentativa de roubo',
  'Área inacessível', 'Coleta'];
/* Grafias/espacos do modelo SMR1 do Bruno (quirks preservados). */
var ROTULO_SMR1 = { 'Palavra-chave incorreta': 'Palavra-chave incorreta ',
  'Recusado': 'Recusado ', 'Avariado': 'Avariado ', 'Faltante': 'Faltante ',
  'Pacote de outra área': 'Pacote de outra área ',
  'Tentativa de roubo': 'Tentativa de roubo ', 'Área inacessível': 'Área inacessível ' };
function motivoSMR1(d) {
  var m = (d && d.motivo) || 'Outro motivo';
  if (m === 'Falha de Coleta' || m === 'Não estava na agencia' ||
      m === 'Agencia fechada' || m === 'Não coletado') return 'Coleta';
  return m;
}
function gerarFinalSMR1(rotas, totais) {
  /* Final SMR1 Cuiaba (modelo logistics-report-smr1-template.md):
     so rotas com insucesso (100% fora), no show 00 (so dispatcher
     sabe), ambulancia = rota sem cluster, ORH estoura >= 08:48,
     MOTIVO DO DS so se DS < 99% com placeholder pro monitor digitar. */
  var ds = totais.pacotes ? totais.entregues / totais.pacotes * 100 : 0;
  var pctF = totais.pacotes ? totais.falhas / totais.pacotes * 100 : 0;
  var ambulancias = (rotas || []).filter(function (r) { return !r.cluster; }).length;
  var cont = {};
  (rotas || []).forEach(function (r) {
    (r.detalhes || []).forEach(function (d) {
      var m = motivoSMR1(d);
      cont[m] = (cont[m] || 0) + (Number(d.quantidade) || 1);
    });
  });
  var out = ['> REPORT FINAL DE ROTAS SMR1', '',
    '📊 Relatório de Performance e DS',
    '🚛 Transportadora: BRAVOX',
    '📅 Data: ' + hoje(), '',
    '📈 DS Final: ' + fmtPct(ds),
    '* Total de pacotes expedidos: ' + totais.pacotes,
    '* Percentual de falhas de entregas: ' + fmtPct(pctF),
    '* Quantidade de falhas de entrega: ' + dois(totais.falhas),
    '* Total de rotas: ' + dois(totais.rotas),
    '* Total de no shows: 00',
    '* Total de ambulâncias: ' + dois(ambulancias), '',
    '🚨 Relatório por Motivos: 🚨'];
  MOTIVOS_SMR1.forEach(function (m) {
    out.push('* ' + (ROTULO_SMR1[m] || m) + ': ' + dois(cont[m] || 0));
  });
  Object.keys(cont).forEach(function (m) {
    if (MOTIVOS_SMR1.indexOf(m) < 0 && cont[m]) out.push('* ' + m + ': ' + dois(cont[m]));
  });
  out.push('', '> 🎯 Performance DS e Justificativa por rota:', '');
  (rotas || []).filter(function (r) {
    return (r.detalhes && r.detalhes.length) || falhasExibidasDe(r) > 0;
  }).forEach(function (r) {
    var rds = r.total ? r.entregues / r.total * 100 : 0;
    out.push('🪪 ' + (r.nome || 'Sem motorista') + ' ' +
      (r.cluster || 'Rota não planejada') + (r.id ? ' #' + r.id : '') +
      ' ✅*' + fmtPct(rds) + '*');
    (r.detalhes || []).forEach(function (d) {
      if (!d.pacote) return;
      var mot = motivoSMR1(d) === 'Coleta'
        ? 'Coleta' + (d.motivoColeta ? ': ' + d.motivoColeta : '')
        : (d.motivo || 'Outro motivo');
      out.push(d.pacote + ' - ' + mot);
    });
    out.push('');
  });
  if (ds < 99) out.push('> MOTIVO DO DS:', '[descreva o que ocorreu]', '');
  var orh = (rotas || []).filter(function (r) {
    return r.orhMin != null && r.orhMin >= 8 * 60 + 48;
  }).length;
  out.push('> ⏳ Rotas Ofenderam ORH - ' + dois(orh) + ' rota');
  return out.join('\n');
}

var MOTIVOS_MON = ['Endereço incompleto/incorreto', 'Palavra-chave incorreta', 'Negócio fechado',
  'Cliente ausente', 'Recusado', 'Faltante', 'Avariado', 'Pacote de outra área',
  'Endereço não visitado', 'O comprador mudou de endereço', 'Área inacessível', 'Tentativa de roubo'];
var ROTULO_MON = { 'Avariado': 'Avaria', 'Pacote de outra área': 'Outra área',
  'Endereço não visitado': 'Não visitado', 'O comprador mudou de endereço': 'Mudou de endereço' };
function motivosMonitoramentoDeDetalhes(rotas) {
  /* Monitoramento v13: motivos vem dos detalhes reais de TODAS as rotas
     com insucesso (regras v12 ja aplicadas em mapearDetalhes:
     transferido fora, cancelado nao reversivel dentro (v34),
     missing/blocked/coleta dentro,
     reconciliacao de quantidade). Metricas sao so fallback: a resposta
     delas nao casava com os nomes esperados e os 12 motivos saiam 00
     com 79 insucessos (SPR9 24/12). */
  var cont = {};
  (rotas || []).forEach(function (r) {
    (r.detalhes || []).forEach(function (d) {
      var mot = d.motivo || 'Outro motivo';
      cont[mot] = (cont[mot] || 0) + (Number(d.quantidade) || 1);
    });
  });
  return cont;
}
function gerarMonitoramento(estacao, totais, contMotivos) {
  var ds = totais.pacotes ? totais.entregues / totais.pacotes * 100 : 0;
  var pctF = totais.pacotes ? totais.falhas / totais.pacotes * 100 : 0;
  var final = totais.emAndamento === 0;
  var out = ['📊 ' + (final ? 'REPORTE FINAL DE MONITORAMENTO - ' + estacao
      : 'REPORTE DE MONITORAMENTO — ' + estacao), '',
    '🚛 Transportadora: BRAVOX', '📅 Data: ' + hoje(),
    '📈 DS ' + (final ? 'Final' : 'Parcial') + ': ' + fmtPct(ds), '',
    '- Total de pacotes expedidos: ' + totais.pacotes + ' 📦',
    '- Total de pacotes entregues: ' + totais.entregues + ' ✅',
    '- Total de pacotes pendentes: ' + dois(totais.pendentes) + ' ⏳',
    '- Total de insucessos: ' + dois(totais.falhas) + ' ❌',
    '- Percentual de falhas de entregas: ' + fmtPct(pctF),
    '- Total de rotas: ' + dois(totais.rotas),
    '- Total de ambulâncias: ' + dois(totais.ambulancias), '',
    '🚨 RELATÓRIO POR MOTIVOS: 🚨', ''];
  MOTIVOS_MON.forEach(function (m) {
    out.push('- ' + (ROTULO_MON[m] || m) + ': ' + dois(contMotivos[m] || 0));
  });
  Object.keys(contMotivos).forEach(function (m) {
    if (MOTIVOS_MON.indexOf(m) < 0 && contMotivos[m]) out.push('- ' + m + ': ' + dois(contMotivos[m]));
  });
  return out.join('\n');
}
function gerarIDs(rotas) {
  var d = new Date();
  return ['Boa noite, segue IDs das rotas de hoje ' + dois(d.getDate()) + '/' + dois(d.getMonth() + 1), '']
    .concat(rotas.filter(function (r) { return r.id; })
      .map(function (r) { return r.id + ' - ' + (r.nome || '(sem motorista)'); }))
    .join('\n');
}
var MOTIVO_PAINEL = {
  'Cliente ausente': 'Não havia ninguém no endereço',
  'Negócio fechado': 'Negócio fechado',
  'Endereço não visitado': 'Endereço não visitado',
  'Avariado': 'Pacote avariado',
  'Faltante': 'Pacote perdido',
  'Recusado': 'O pacote foi recusado',
  'Endereço incompleto/incorreto': 'Faltam dados do endereço',
  'Palavra-chave incorreta': 'O destinatário não disse a palavra-chave',
  'Pacote de outra área': 'O pacote não pertence à região',
  'Área inacessível': 'Fica em uma área inacessível',
  'O comprador mudou de endereço': 'O comprador mudou de endereço',
  'Cancelamento': 'Envio cancelado',
  'Envio cancelado': 'Envio cancelado',
  'Suspenso por fraude': 'Suspenso por fraude',
  'Tentativa de roubo': 'Tentativa de roubo'
};
function motivoPainel(d) {
  if (!d) return 'Outro motivo';
  if (detalheEnvioCancelado(d)) return 'Envio cancelado';
  if (d.motivo === 'Falha de Coleta')
    return 'Falha de coleta' + (d.motivoColeta ? ': ' + d.motivoColeta : '');
  return MOTIVO_PAINEL[d.motivo] || d.motivo || 'Outro motivo';
}
function gerarIDsInsucessos(rotas) {
  /* Formato geral (Bruno 26/12): nome completo cluster #idRota e abaixo
     shipmentId - motivo na grafia do painel. So rotas com insucesso,
     ordenadas por cluster; shipment repetido na rota entra uma vez. */
  var blocos = [];
  (rotas || []).slice().sort(function (a, b) {
    return String(a.cluster || '').localeCompare(String(b.cluster || ''),
      undefined, { numeric: true }) ||
      String(a.nome || '').localeCompare(String(b.nome || ''));
  }).forEach(function (r) {
    var vistos = {}, linhas = [];
    (r.detalhes || []).slice().sort(function (a, b) {
      var pa = a.parada == null ? 9999 : a.parada, pb = b.parada == null ? 9999 : b.parada;
      return pa - pb || String(a.pacote || '').localeCompare(String(b.pacote || ''));
    }).forEach(function (d) {
      if (!d.pacote || vistos[d.pacote]) return;
      vistos[d.pacote] = true;
      linhas.push(d.pacote + ' - ' + motivoPainel(d));
    });
    if (!linhas.length) return;
    blocos.push((r.nome || 'Sem motorista') + ' ' +
      (r.cluster || 'Rota não planejada') + (r.id ? ' #' + r.id : '') +
      '\n' + linhas.join('\n'));
  });
  return blocos.join('\n\n');
}
var SINGULAR_MATRIZ = { 'Cliente ausente': 'Cliente Ausente', 'Negócio fechado': 'Negócio Fechado',
  'Endereço incompleto/incorreto': 'Endereço Incorreto',
  'Palavra-chave incorreta': 'Palavra-chave Incorreta', 'Pacote de outra área': 'Outra Área',
  'Endereço não visitado': 'Não Visitado', 'Área inacessível': 'Área Inacessível',
  'O comprador mudou de endereço': 'Mudou de Endereço', 'Falha de Coleta': 'Falha de Coleta' };
var PLURAL_MATRIZ = { 'Cliente ausente': 'Clientes Ausentes', 'Negócio fechado': 'Negócios Fechados',
  'Endereço incompleto/incorreto': 'Endereços Incorretos',
  'Palavra-chave incorreta': 'Palavras-chave Incorretas', 'Pacote de outra área': 'Outras Áreas',
  'Endereço não visitado': 'Não Visitados', 'Área inacessível': 'Áreas Inacessíveis',
  'O comprador mudou de endereço': 'Mudaram de Endereço', 'Falha de Coleta': 'Falhas de Coleta' };
function gerarMatriz(rotas) {
  /* Matriz de Fechamento (modelo logistics-matriz-fechamento-template.md):
     cluster, IDs dos insucessos na ordem da parada separados por virgula,
     motivos com contagem singular/plural e Solicitacao de Encerramento
     em branco. Detalhes vem com as regras dos finais (BAD_ADDRESS
     cancelado dentro, transferido/ambulancia fora). */
  return (rotas || []).map(function (r) {
    var vistos = {}, ids = [], cont = {}, ordem = [];
    (r.detalhes || []).slice().sort(function (a, b) {
      var pa = a.parada == null ? 9999 : a.parada, pb = b.parada == null ? 9999 : b.parada;
      return pa - pb || String(a.pacote || '').localeCompare(String(b.pacote || ''));
    }).forEach(function (d) {
      if (d.pacote && vistos[d.pacote]) return;
      if (d.pacote) { vistos[d.pacote] = true; ids.push(d.pacote); }
      var m = d.motivo || 'Outro motivo';
      if (!cont[m]) { cont[m] = 0; ordem.push(m); }
      cont[m] += Number(d.quantidade) || 1;
    });
    var motivos = ordem.map(function (m) {
      var n = cont[m];
      return dois(n) + ' ' + (n === 1 ? (SINGULAR_MATRIZ[m] || m)
        : (PLURAL_MATRIZ[m] || PLURAL[m] || m + 's'));
    }).join(', ');
    return ['📋 *Matriz de Fechamento*', '',
      '🚛 *Rota:* ' + (r.cluster || 'Rota não planejada'), '',
      '🆔 *ID:* ' + (ids.length ? ids.join(', ') : 'nenhum'), '',
      '❗ *Motivo:* ' + (motivos ? motivos + '.' : 'nenhum.'), '',
      '✅ *Solicitação de Encerramento:*'].join('\n');
  }).join('\n\n');
}
function totaisDe(rotas) {
  var t = { pacotes: 0, entregues: 0, pendentes: 0, falhas: 0, rotas: rotas.length,
    ambulancias: 0, emAndamento: 0 };
  rotas.forEach(function (r) {
    t.pacotes += r.total; t.entregues += r.entregues; t.pendentes += r.pendentes;
    t.falhas += falhasExibidasDe(r);
    if (r.ambulancia) t.ambulancias++;
    if (r.emAndamento) t.emAndamento++;
  });
  return t;
}
function conferencia(somaMotivos, totalInsucessos) {
  var dif = totalInsucessos - somaMotivos;
  if (dif === 0) return { ok: true, linha: '✅ Conferência: motivos somam ' + somaMotivos +
    ' = insucessos ' + totalInsucessos + '.' };
  if (Math.abs(dif) === 1) return { ok: true, linha: '⚠️ Conferência: motivos somam ' + somaMotivos +
    ' e insucessos são ' + totalInsucessos + ' (diferença de 1, divergência conhecida do painel).' };
  return { ok: false, linha: '⛔ Conferência: motivos somam ' + somaMotivos + ' e insucessos são ' +
    totalInsucessos + ' — NÃO é seguro enviar, confira no painel.' };
}

/* ================= coletor: captura + replay ================= */
var CHECKPOINTS_PADRAO = 'on_way_destination_facility_dc,on_way_destination_facility_nex,' +
  'routes_pickup_pending,close,active,at_destination_facility_dc,at_destination_facility_nex,' +
  'on_hold,cancelled,return_to_station';
function limparCheckpoints(s, manterXpt) {
  var lista = String(s || CHECKPOINTS_PADRAO).split(',')
    .filter(function (x) { return x && (manterXpt || !/xpt/i.test(x)); });
  if (!lista.length) lista = CHECKPOINTS_PADRAO.split(',');
  if (manterXpt) {
    /* Motoristas: rota nao atribuida fica No XPT; sem esses checkpoints
       ela nem volta na coleta. Outros reportes seguem excluindo. */
    ['at_destination_facility_xpt', 'on_way_destination_facility_xpt'].forEach(function (x) {
      if (lista.indexOf(x) < 0) lista.push(x);
    });
  }
  return lista.join(',');
}
function corpoRotas(tpl, estacao, page, pageSize, manterXpt, modoCheckpoints) {
  var b = {};
  Object.keys(tpl || {}).forEach(function (k) { b[k] = tpl[k]; });
  delete b.failed_packages; delete b.failed_packages_retryable; delete b.onlyRetryable;
  b.serviceCenterId = estacao;
  b.page = page; b.pageSize = pageSize;
  b.siteId = b.siteId || 'MLB';
  if (manterXpt) {
    /* Motoristas (v20): checkpoints EXATAMENTE como capturados da pagina.
       Se o capturado tinha xpt, mantem; se nao tinha, mantem valido sem
       inventar checkpoint. NUNCA omitir internal_checkpoints se o
       template tinha: omitir deu HTTP 422 no get-routes-list (v18/v19).
       Rota No XPT que o replay nao trouxer entra pela mescla das rotas
       capturadas da propria pagina. */
    b.internal_checkpoints = (tpl && tpl.internal_checkpoints)
      ? tpl.internal_checkpoints : CHECKPOINTS_PADRAO;
  } else {
    b.internal_checkpoints = limparCheckpoints(b.internal_checkpoints, false);
  }
  b.order_by = b.order_by || 'performance';
  return b;
}
function corpoRotasExato(tpl, estacao, pageSize) {
  /* Retry pos-422: body capturado exato, so troca serviceCenterId e
     pageSize. Todo o resto (internal_checkpoints, page, siteId,
     order_by e qualquer outro campo) vai como a pagina mandou. */
  var b = {};
  Object.keys(tpl || {}).forEach(function (k) { b[k] = tpl[k]; });
  b.serviceCenterId = estacao;
  b.pageSize = pageSize;
  return b;
}
function corpoRotasPadrao(estacao, page) {
  /* Template padrao conhecido valido (v14): sem flags extras.
     v31 SMS2: NUNCA construir destination_facility_types (montar
     [SC]/[XPT] deu HTTP 422 em 27/12). Sem o filtro capturado da
     pagina, coleta sem esse campo e separa SC/XPT no cliente pelo
     facility da rota. */
  return { serviceCenterId: estacao, page: page || 1, pageSize: 50,
    siteId: 'MLB', internal_checkpoints: CHECKPOINTS_PADRAO,
    order_by: 'performance' };
}
function tokensDestinoCapturado(valor, saida, profundidade) {
  saida = saida || [];
  if ((profundidade || 0) > 5 || valor == null) return saida;
  if (typeof valor === 'string') {
    valor.toUpperCase().split(/[^A-Z0-9]+/).forEach(function (t) {
      if (t) saida.push(t);
    });
  } else if (Array.isArray(valor)) {
    valor.forEach(function (v) {
      tokensDestinoCapturado(v, saida, (profundidade || 0) + 1);
    });
  } else if (typeof valor === 'object') {
    Object.keys(valor).forEach(function (k) {
      tokensDestinoCapturado(valor[k], saida, (profundidade || 0) + 1);
    });
  }
  return saida;
}
function destinoCapturadoBate(body, tipoNodo) {
  /* So reaproveita o filtro se o valor que a PROPRIA pagina mandou
     indica o Tipo de Nodo escolhido. O valor em si nao e interpretado
     nem reconstruido: ele vai exatamente como foi capturado. */
  if (!tipoNodo || !body ||
      !Object.prototype.hasOwnProperty.call(body, 'destination_facility_types'))
    return false;
  var tokens = tokensDestinoCapturado(body.destination_facility_types);
  if (tipoNodo === 'XPT')
    return tokens.indexOf('XPT') >= 0 || tokens.indexOf('EMS9') >= 0 || tokens.indexOf('EDF3') >= 0;
  return tokens.indexOf('SC') >= 0;
}
function corpoCapturadoSemSubset(body) {
  /* Body capturado da pagina removendo SO o que transforma a coleta
     em subconjunto (falhas/carrier). destination_facility_types e
     todo o resto vao exatamente como a pagina mandou. */
  var b = {};
  Object.keys(body || {}).forEach(function (k) { b[k] = body[k]; });
  delete b.failed_packages;
  delete b.failed_packages_retryable;
  delete b.onlyRetryable;
  delete b.carriers_ids;
  return b;
}
function formaDestinoSegura(valor, profundidade) {
  /* Shape do destination_facility_types pro diagnostico, sem IDs nem
     texto livre: so estrutura/tipos e enums conhecidos SC/XPT/EMS9/
     SMS2. Qualquer outra string vira apenas "string" e numero vira
     apenas "number" (valor nunca aparece). */
  profundidade = profundidade || 0;
  if (valor == null) return 'null';
  if (Array.isArray(valor)) {
    if (profundidade > 4) return 'array:' + valor.length;
    var formas = [];
    valor.slice(0, 5).forEach(function (v) {
      var f = formaDestinoSegura(v, profundidade + 1);
      if (formas.indexOf(f) < 0) formas.push(f);
    });
    return 'array:' + valor.length + '[' + formas.join('|') + ']';
  }
  if (typeof valor === 'object') {
    if (profundidade > 4) return 'object';
    var partes = Object.keys(valor).slice(0, 8).map(function (k) {
      var chave = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) ? k : 'chave';
      return chave + ':' + formaDestinoSegura(valor[k], profundidade + 1);
    });
    return 'object{' + partes.join(',') + '}';
  }
  if (typeof valor === 'string') {
    var v = valor.trim().toUpperCase();
    return (['SC', 'XPT', 'EMS9', 'SMS2', 'EDF3', 'SDF1'].indexOf(v) >= 0 ||
      /^[A-Z_][A-Z_-]{1,31}$/.test(v)) ? 'string:' + v : 'string';
  }
  return typeof valor;
}
function sinaisNodoRota(r) {
  var texto = [r && r.facilityType, r && r.facilityId]
    .filter(Boolean).join(' ').toUpperCase();
  var tokens = texto.split(/[^A-Z0-9]+/).filter(Boolean);
  return {
    xpt: tokens.indexOf('XPT') >= 0 || tokens.indexOf('EMS9') >= 0 || tokens.indexOf('EDF3') >= 0 || texto.indexOf('PLANALTINA') >= 0 ||
      texto.indexOf('PONTA PORA') >= 0 || texto.indexOf('PONTA PORÃ') >= 0,
    sc: tokens.indexOf('SC') >= 0 || tokens.indexOf('SMS2') >= 0 || tokens.indexOf('SDF1') >= 0 || texto.indexOf('BRASILIA') >= 0 || texto.indexOf('BRASÍLIA') >= 0 ||
      texto.indexOf('DOURADOS') >= 0,
    texto: texto.trim()
  };
}
function rotaDoTipoNodo(r, tipoNodo, permitirSemFacility) {
  if (!tipoNodo) return true;
  var sinais = sinaisNodoRota(r);
  /* facilityId manda quando ele identifica a base: EMS9=XPT, SMS2=SC.
     Tipo generico (delivery/pickup/etc.) nao zera a rota sozinho. */
  var fid = String((r && r.facilityId) || '').toUpperCase();
  if (fid === 'EMS9' || fid === 'EDF3') return tipoNodo === 'XPT';
  if (fid === 'SMS2' || fid === 'SDF1') return tipoNodo === 'SC';
  if (sinais.xpt && !sinais.sc) return tipoNodo === 'XPT';
  if (sinais.sc && !sinais.xpt) return tipoNodo === 'SC';
  if (sinais.xpt && sinais.sc) return true;
  return !!permitirSemFacility;
}
function resumoCorpoColeta(body) {
  /* So chaves/valores nao sensiveis: nunca token, ids de carrier/pacote
     ou texto livre. Flags extras entram so como presente/contagem. */
  body = body || {};
  var partes = [];
  ['serviceCenterId', 'page', 'pageSize', 'siteId', 'order_by',
   'internal_checkpoints'].forEach(function (k) {
    if (body[k] != null) partes.push(k + '=' + body[k]);
  });
  Object.keys(body).forEach(function (k) {
    if (['serviceCenterId','page','pageSize','siteId','order_by',
         'internal_checkpoints'].indexOf(k) >= 0) return;
    var v = body[k];
    if (k === 'destination_facility_types')
      partes.push(k + '=' + formaDestinoSegura(v));
    else if (Array.isArray(v)) partes.push(k + '=[array:' + v.length + ']');
    else if (typeof v === 'boolean' || typeof v === 'number')
      partes.push(k + '=' + v);
    else partes.push(k + '=(presente)');
  });
  return partes.length ? partes.join(', ') : '(body vazio)';
}
function diagnosticoTentativasColeta(tentativas) {
  var linhas = ['Reporte Direto v62', 'Tentativas da coleta get-routes-list (sem token):'];
  (tentativas || []).forEach(function (t, i) {
    linhas.push('- ' + (i + 1) + '. ' + t.rotulo + ' -> ' + t.status +
      ' | body: ' + resumoCorpoColeta(t.body));
  });
  return linhas.join('\n');
}
function resumoContagensColeta(diag) {
  diag = diag || {};
  var c = diag.contagens || {};
  var linhas = ['Diagnóstico dos filtros da coleta (sem token):',
    '- base/tipoNodo/modo: ' + (diag.estacao || '-') + ' / ' +
      (diag.tipoNodo || '-') + ' / ' + (diag.modo || '-'),
    '- rotas antes dos filtros: ' + (c.antes != null ? c.antes : '-'),
    '- após filtro Tipo de Nodo: ' + (c.aposNodo != null ? c.aposNodo : '-') +
      (diag.bodyFiltradoNodo ? ' (body já filtrado pelo nodo; cliente não refiltrou facility)' : ''),
    '- após exclusão checkpoint XPT: ' + (c.aposCheckpoint != null ? c.aposCheckpoint : '-'),
    '- após filtro carrier BRAVOX: ' + (c.aposCarrier != null ? c.aposCarrier : '-'),
    '- carriers encontrados: ' + (diag.carriersEncontrados && diag.carriersEncontrados.length
      ? diag.carriersEncontrados.join(', ') : '(nenhum)'),
    '- facilities encontradas: ' + (diag.facilitiesEncontradas && diag.facilitiesEncontradas.length
      ? diag.facilitiesEncontradas.join(', ') : '(nenhuma)')];
  if (diag.capturadasPagina != null)
    linhas.push('- rotas capturadas da página: ' + diag.capturadasPagina +
      '; adicionadas da página: ' + (diag.adicionadasPagina || 0));
  return linhas.join('\n');
}
function diagnosticoErroColeta(diag, tentativas) {
  var partes = [];
  if (tentativas && tentativas.length)
    partes.push(diagnosticoTentativasColeta(tentativas));
  else if (diag && diag.tentativas && diag.tentativas.length)
    partes.push(diagnosticoTentativasColeta(diag.tentativas));
  else partes.push('Tentativas da coleta get-routes-list (sem token):\n- (nenhuma tentativa registrada)');
  partes.push(resumoContagensColeta(diag));
  return partes.join('\n\n');
}
var NOMES_METRICAS = ['failed_packages_top_list_metric', 'failed_routes_metric', 'bag_metric',
  'packages_delivered_metric', 'packages_not_delivered_metric', 'packages_pending_metric',
  'packages_pickup_metric', 'packages_not_pickup_metric', 'packages_pending_pickup_metric',
  'routes_active_metric', 'routes_dedicated_delivery_metric', 'routes_dedicated_pickup_metric',
  'routes_mixed_metric'];
function corpoMetricas(tpl, estacao) {
  var b = {};
  Object.keys(tpl || {}).forEach(function (k) { b[k] = tpl[k]; });
  delete b.failed_packages; delete b.failed_packages_retryable; delete b.onlyRetryable;
  b.serviceCenterId = estacao;
  b.names = NOMES_METRICAS.slice();
  b.siteId = b.siteId || 'MLB';
  b.internal_checkpoints = limparCheckpoints(b.internal_checkpoints);
  b.order_by = b.order_by || 'performance';
  return b;
}

function mesclarRotasCapturadas(replay, pagina, estacao) {
  var ids = {}, clusters = {}, out = [];
  (replay || []).forEach(function (r) {
    if (!r) return;
    var copia = {}; Object.keys(r).forEach(function (k) { copia[k] = r[k]; });
    copia.__rdOrigem = 'replay'; out.push(copia);
    if (r.id != null) ids[String(r.id)] = true;
    if (r.cluster) clusters[String(r.cluster).replace(/^>/, '').toUpperCase()] = true;
  });
  var adicionadas = 0;
  (pagina || []).forEach(function (r) {
    if (!r) return;
    if (estacao && r.serviceCenterId &&
        String(r.serviceCenterId).toUpperCase() !== String(estacao).toUpperCase()) return;
    var cluster = r.cluster ? String(r.cluster).replace(/^>/, '').toUpperCase() : '';
    if ((r.id != null && ids[String(r.id)]) || (cluster && clusters[cluster])) return;
    var copia = {}; Object.keys(r).forEach(function (k) { copia[k] = r[k]; });
    copia.__rdOrigem = 'página'; out.push(copia); adicionadas++;
    if (r.id != null) ids[String(r.id)] = true;
    if (cluster) clusters[cluster] = true;
  });
  out.adicionadasPagina = adicionadas;
  return out;
}
function criarColetor(env, aoCapturar) {
  var estado = { token: null, tplRotas: null, tplMetricas: null, tplDetalheQuery: null,
    detalheCapturado: false, abaDetalheCapturada: null, rotasPagina: [],
    abaDetalheAprendida: null, armado: false, interno: false };
  var fetchOriginal = env.fetch ? env.fetch.bind(env) : null;
  var XHR = env.XMLHttpRequest;
  var xhrOpen = XHR && XHR.prototype.open;
  var xhrHeader = XHR && XHR.prototype.setRequestHeader;
  var xhrSend = XHR && XHR.prototype.send;

  function capturar(url, method, headers, corpoTxt) {
    if (estado.interno || !url) return;
    var u = String(url);
    var tok = headers && (headers['x-csrf-token'] || headers['X-Csrf-Token']);
    if (tok && /logistics\/api\//.test(u)) estado.token = tok;
    var corpo = null;
    try { corpo = corpoTxt ? JSON.parse(corpoTxt) : null; } catch (e) { corpo = null; }
    if (/get-routes-list/.test(u) && corpo) estado.tplRotas = corpo;
    if (/get-routes-metrics-summaries/.test(u) && corpo) estado.tplMetricas = corpo;
    if (/monitoring-route\/route-detail/.test(u)) {
      /* Guarda SO valores seguros (failedRoutesTab/siteId), nunca routeId.
         O valor que a propria pagina usa e a variante certa do replay:
         true/false/0/1 deram HTTP 422 e omitido mistura transferidos. */
      var q = u.split('?')[1] || '';
      var params = {};
      q.split('&').forEach(function (par) {
        if (!par) return;
        var i = par.indexOf('=');
        var k = i >= 0 ? par.slice(0, i) : par;
        var v = i >= 0 ? par.slice(i + 1) : '';
        try { k = decodeURIComponent(k.replace(/\+/g, ' ')); } catch (e) {}
        try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) {}
        if (k === 'failedRoutesTab' || k === 'siteId') params[k] = v;
      });
      estado.tplDetalheQuery = params;
      estado.detalheCapturado = true;
      estado.abaDetalheCapturada = Object.prototype.hasOwnProperty.call(params, 'failedRoutesTab')
        ? params.failedRoutesTab : null;
    }
    if (aoCapturar) aoCapturar(estado);
  }
  function capturarRespostaRotas(url, json) {
    if (estado.interno || !/get-routes-list/.test(String(url || ''))) return;
    var rotas = (json && json.routes) || [];
    if (!Array.isArray(rotas) || !rotas.length) return;
    /* Resposta da propria pagina (sem filtro, como o Bruno ve na tela):
       guarda as rotas cruas em memoria, dedupe id/cluster, captura mais
       nova substitui a antiga. E a reserva pra rota No XPT visivel que
       o replay nao traz. */
    var porChave = {}, ordem = [];
    estado.rotasPagina.concat(rotas).forEach(function (r) {
      if (!r) return;
      var k = r.id != null ? 'id' + r.id :
        'cl' + String(r.cluster || '').replace(/^>/, '').toUpperCase();
      if (!porChave[k]) ordem.push(k);
      porChave[k] = r;
    });
    estado.rotasPagina = ordem.map(function (k) { return porChave[k]; });
    if (aoCapturar) aoCapturar(estado);
  }
  function headersParaObjeto(h) {
    var out = {};
    if (!h) return out;
    if (typeof h.forEach === 'function') { h.forEach(function (v, k) { out[String(k).toLowerCase()] = v; }); return out; }
    if (Array.isArray(h)) { h.forEach(function (par) { out[String(par[0]).toLowerCase()] = par[1]; }); return out; }
    Object.keys(h).forEach(function (k) { out[k.toLowerCase()] = h[k]; });
    return out;
  }
  function armar() {
    if (estado.armado) return;
    estado.armado = true;
    if (fetchOriginal) {
      env.fetch = function (input, init) {
        try {
          var url = typeof input === 'string' ? input : (input && input.url);
          var method = (init && init.method) || (input && input.method) || 'GET';
          capturar(url, method, headersParaObjeto(init && init.headers), init && init.body);
        } catch (e) { /* nunca quebrar a pagina */ }
        var promessa = fetchOriginal(input, init);
        try {
          if (!estado.interno && /get-routes-list/.test(String(url || '')) &&
              promessa && typeof promessa.then === 'function') {
            promessa.then(function (resp) {
              try {
                var clone = resp && resp.clone ? resp.clone() : resp;
                if (clone && clone.text) clone.text().then(function (txt) {
                  try { capturarRespostaRotas(url, JSON.parse(txt)); } catch (e) {}
                }, function () {});
              } catch (e) {}
            }, function () {});
          }
        } catch (e) {}
        return promessa;
      };
    }
    if (XHR) {
      XHR.prototype.open = function (method, url) {
        this.__rd = { method: method, url: url, headers: {} };
        return xhrOpen.apply(this, arguments);
      };
      XHR.prototype.setRequestHeader = function (nome, valor) {
        if (this.__rd) this.__rd.headers[String(nome).toLowerCase()] = valor;
        return xhrHeader.apply(this, arguments);
      };
      XHR.prototype.send = function (corpo) {
        try {
          if (this.__rd) {
            capturar(this.__rd.url, this.__rd.method, this.__rd.headers,
              typeof corpo === 'string' ? corpo : null);
            if (!estado.interno && /get-routes-list/.test(String(this.__rd.url || '')) &&
                typeof this.addEventListener === 'function') {
              var self = this;
              this.addEventListener('load', function () {
                try {
                  var json = self.responseType === 'json' ? self.response :
                    JSON.parse(self.responseText || 'null');
                  capturarRespostaRotas(self.__rd && self.__rd.url, json);
                } catch (e) {}
              });
            }
          }
        } catch (e) { /* nunca quebrar a pagina */ }
        return xhrSend.apply(this, arguments);
      };
    }
  }
  function desarmar() {
    if (!estado.armado) return;
    estado.armado = false;
    if (fetchOriginal) env.fetch = fetchOriginal;
    if (XHR) {
      XHR.prototype.open = xhrOpen;
      XHR.prototype.setRequestHeader = xhrHeader;
      XHR.prototype.send = xhrSend;
    }
  }
  function pronto() { return !!(estado.token && estado.tplRotas); }
  function pedirComStatus(url, opcoes) {
    estado.interno = true;
    var headers = { accept: 'application/json' };
    if (estado.token) headers['x-csrf-token'] = estado.token;
    if (opcoes && opcoes.body) headers['content-type'] = 'application/json';
    return fetchOriginal(url, {
      method: (opcoes && opcoes.method) || 'GET',
      headers: headers,
      credentials: 'include',
      body: opcoes && opcoes.body ? JSON.stringify(opcoes.body) : undefined
    }).then(function (resp) {
      return resp.text().then(function (txt) {
        estado.interno = false;
        var json = null;
        try { json = JSON.parse(txt); } catch (e) { json = null; }
        return { status: resp.status, ok: !!resp.ok, json: json };
      });
    }, function (err) { estado.interno = false; throw err; });
  }
  function pedir(url, opcoes) {
    return pedirComStatus(url, opcoes).then(function (r) {
      if (!r.ok) {
        var e = new Error('painel respondeu ' + r.status + ' em ' + url.split('?')[0]);
        e.status = r.status;
        throw e;
      }
      return r.json;
    });
  }
  function coletarRotas(estacao, opcoes) {
    var manterXpt = !!(opcoes && opcoes.manterXpt);
    /* v28: cascata anti-422 em TODOS os reportes. Monitoramento SPR9
       deu 422 no caminho antigo (27/12), entao Ranking, Final SPR6 e
       IDs das rotas entram junto. Nao-Motoristas seguem sem XPT:
       body capturado com checkpoint XPT e pulado pro padrao sem xpt
       e o fallback de capturadas tambem exclui rota No XPT. */
    var usarCascata = true;
    var pedidos = (opcoes && opcoes.pedidos) || [];
    var tipoNodo = (opcoes && opcoes.tipoNodo) || null;

    function capturadasUtilizaveis() {
      return estado.rotasPagina.filter(function (r) {
        if (r.serviceCenterId &&
            String(r.serviceCenterId).toUpperCase() !== String(estacao).toUpperCase())
          return false;
        /* Nao-Motoristas excluem XPT tambem no fallback de capturadas:
           rota No XPT visivel na tela nao entra nesses reportes. */
        if (tipoNodo && !rotaDoTipoNodo(mapearRota(r), tipoNodo, false)) return false;
        if (!manterXpt && !tipoNodo && /xpt/i.test([r.internalCheckpoint,
            r.internal_checkpoint, r.checkpoint, r.substatus,
            r.routeStatus, r.status].filter(Boolean).join(' '))) return false;
        return true;
      });
    }
    function finalizar(brutasReplay, modo, tentativas, aviso, bodyFiltradoNodo) {
      /* Mescla das rotas capturadas da propria pagina: no Motoristas e
         por aqui que a rota nao atribuida/No XPT visivel na tela entra.
         Nos outros reportes as capturadas so entram se o replay falhar
         de vez (modo somente-pagina), e sem rota XPT. */
      var brutas = manterXpt
        ? mesclarRotasCapturadas(brutasReplay, estado.rotasPagina, estacao)
        : modo === 'somente-pagina'
          ? mesclarRotasCapturadas([], capturadasUtilizaveis(), estacao)
          : brutasReplay;
      brutas.totalReplay = brutasReplay.length;
      brutas.coletaModo = modo;
      var mapeadas = brutas.map(mapearRota);
      /* v32: se o body ja levava o filtro Tipo de Nodo da pagina,
         nao refiltrar facility no cliente (era caminho pra zerar
         EMS9 com/sem filtro). Sem body filtrado, aceita facilityId
         EMS9/SMS2 e facilityType/type/nodeType/destinationFacilityType. */
      var aposNodo = bodyFiltradoNodo ? mapeadas.slice()
        : mapeadas.filter(function (r) {
            return rotaDoTipoNodo(r, tipoNodo, false);
          });
      var aposCheckpoint = aposNodo.filter(function (r) {
        /* v28: nao-Motoristas excluem rota No XPT tambem no cliente,
           mesmo se alguma estrategia a trouxer. */
        return manterXpt || tipoNodo === 'XPT' || !/xpt/i.test(r.checkpoint || '');
      });
      var filtradas = aposCheckpoint.filter(function (r) {
        /* Cluster pedido entra mesmo com carrier vazio/outro:
           nao atribuida pode nao ter BRAVOX ainda. */
        if (pedidos.some(function (item) { return casaItem(r, item); })) return true;
        return !r.carrier || carrierBravox(r.carrier) || (manterXpt && r.naoAtribuida);
      });
      function contarValores(lista, fn) {
        var cont = {};
        lista.forEach(function (r) {
          var v = fn(r) || '(vazio)';
          cont[v] = (cont[v] || 0) + 1;
        });
        return Object.keys(cont).sort().slice(0, 20).map(function (v) {
          return v + ' x' + cont[v];
        });
      }
      filtradas.coletaDiag = { estacao: estacao, tipoNodo: tipoNodo, modo: modo,
        bodyFiltradoNodo: !!bodyFiltradoNodo,
        contagens: { antes: mapeadas.length, aposNodo: aposNodo.length,
          aposCheckpoint: aposCheckpoint.length, aposCarrier: filtradas.length },
        carriersEncontrados: contarValores(mapeadas, function (r) { return r.carrier; }),
        facilitiesEncontradas: contarValores(mapeadas, function (r) {
          return [r.facilityId, r.facilityType].filter(Boolean).join('/');
        }),
        totalRetornadas: brutas.length,
        totalReplay: brutas.totalReplay != null ? brutas.totalReplay : brutas.length,
        capturadasPagina: estado.rotasPagina.length,
        clustersPagina: estado.rotasPagina.map(function (r) {
          return r.cluster || 'sem cluster'; }),
        adicionadasPagina: brutas.adicionadasPagina || 0,
        tentativas: tentativas || [],
        aviso: aviso || null,
        checkpoints: modo === 'somente-pagina'
          ? 'replay falhou (422); so rotas capturadas da pagina'
          : modo === 'padrao-v14' ? 'padrao v14 sem xpt'
          : modo === 'capturado-tipo-nodo'
            ? 'body capturado com Tipo de Nodo da pagina (sem falhas/carrier)'
          : modo === 'exato' ? 'body capturado exato'
          : modo === 'exato-pagina1' ? 'body capturado, so page=1'
          : (manterXpt ? 'capturado da pagina' : 'padrao sem xpt') };
      return filtradas;
    }

    if (usarCascata) {
      /* v28: cascata sem loop contra o 422 em todos os reportes
         (Monitoramento SPR9 deu 422 no caminho antigo em 27/12). 1) body capturado exato valido, sem mudar
         nada; 2) body capturado so com page=1; 3) template padrao
         v14 (sem xpt); 4) se tudo der 422 e houver rotas capturadas
         da pagina utilizaveis, gera so com elas, com aviso. Cada
         estrategia roda no maximo uma vez; body identico ao anterior
         e pulado. Nao-Motoristas: body capturado com checkpoint XPT
         nao e exato valido (traria rota No XPT) — pula direto pro
         padrao sem xpt. */
      var tentativas = [];
      var tpl = estado.tplRotas || {};
      var mesmaEstacao = !tpl.serviceCenterId ||
        String(tpl.serviceCenterId).toUpperCase() === String(estacao).toUpperCase();
      var subconjunto = !!(tpl.failed_packages || tpl.failed_packages_retryable ||
        tpl.onlyRetryable || (Array.isArray(tpl.carriers_ids) && tpl.carriers_ids.length));
      var capturadoComXpt = !manterXpt && /xpt/i.test(tpl.internal_checkpoints || '');
      function cloneBody(b) {
        var c = {}; Object.keys(b || {}).forEach(function (k) { c[k] = b[k]; }); return c;
      }
      var estrategias = [];
      /* v31 SMS2/EMS9: destination_facility_types montado na mao
         ([SC]/[XPT]) deu 422. Se o body capturado da pagina ja traz
         o Tipo de Nodo escolhido, reaproveita esse body removendo SO
         failed_packages/carriers — o campo vai exatamente como a
         pagina mandou, mesmo se a captura veio da aba de falhas. */
      var destinoPresente = Object.prototype.hasOwnProperty.call(
        tpl, 'destination_facility_types');
      var destinoBate = mesmaEstacao && destinoCapturadoBate(tpl, tipoNodo);
      var destinoOutro = !!tipoNodo && destinoPresente && !destinoBate;
      if (destinoBate) {
        estrategias.push({ modo: 'capturado-tipo-nodo', bodyFiltradoNodo: true,
          rotulo: 'body capturado com Tipo de Nodo da pagina (sem falhas/carrier)',
          primeiraPagina: Number(tpl.page) || 1,
          corpo: function (page, primeira) {
            var b = corpoCapturadoSemSubset(tpl);
            if (!primeira) b.page = page;
            return b;
          } });
      }
      if (Object.keys(tpl).length && mesmaEstacao && !subconjunto &&
          !capturadoComXpt && !destinoOutro) {
        estrategias.push({ modo: 'exato', bodyFiltradoNodo: destinoBate,
          rotulo: 'body capturado exato',
          primeiraPagina: Number(tpl.page) || 1,
          corpo: function (page, primeira) {
            var b = cloneBody(tpl); if (!primeira) b.page = page; return b; } });
        estrategias.push({ modo: 'exato-pagina1', bodyFiltradoNodo: destinoBate,
          rotulo: 'body capturado, so page=1',
          primeiraPagina: 1,
          corpo: function (page) { var b = cloneBody(tpl); b.page = page; return b; } });
      } else if (!destinoBate) {
        tentativas.push({ rotulo: 'body capturado exato', status: 'pulada (' +
          (!Object.keys(tpl).length ? 'sem body capturado'
            : !mesmaEstacao ? 'capturado de outra estacao'
            : destinoOutro ? 'Tipo de Nodo capturado nao bate com a base escolhida; coleta sem o campo e filtra pelo facility'
            : capturadoComXpt ? 'capturado com checkpoint XPT; reporte exclui XPT, vai pro padrao sem xpt'
            : 'capturado com filtro de falhas/carrier, seria subconjunto') + ')',
          body: tpl });
      }
      /* Padrao vai SEM destination_facility_types: a separacao
         SC/XPT acontece no cliente pelo facility de cada rota. */
      estrategias.push({ modo: 'padrao-v14', rotulo: 'template padrao v14',
        primeiraPagina: 1,
        corpo: function (page) { return corpoRotasPadrao(estacao, page); } });

      function tentarEstrategia(idx, corposVistos) {
        if (idx >= estrategias.length) {
          var capturadas = capturadasUtilizaveis();
          if (capturadas.length) {
            tentativas.push({ rotulo: 'so rotas capturadas da pagina',
              status: 'usada (' + capturadas.length + ' rotas)', body: {} });
            return Promise.resolve(finalizar([], 'somente-pagina', tentativas,
              '⚠️ O painel respondeu 422 em todas as tentativas de coleta; ' +
              'reporte gerado só com as rotas capturadas da página (' +
              capturadas.length + ') — confira se não falta rota' +
              (manterXpt ? ' da lista.' : ' da base.')));
          }
          var e = new Error('painel respondeu 422 em ' +
            '/logistics/api/monitoring/get-routes-list e nao havia rotas ' +
            'capturadas da pagina');
          e.status = 422;
          e.diag = diagnosticoErroColeta({ estacao: estacao, tipoNodo: tipoNodo,
            modo: 'sem-coleta', capturadasPagina: estado.rotasPagina.length,
            contagens: { antes: estado.rotasPagina.length, aposNodo: capturadas.length,
              aposCheckpoint: capturadas.length, aposCarrier: 0 },
            carriersEncontrados: [], facilitiesEncontradas: [] }, tentativas);
          throw e;
        }
        var est = estrategias[idx];
        var primeiroBody = est.corpo(est.primeiraPagina, true);
        var chave = JSON.stringify(primeiroBody);
        if (corposVistos[chave]) {
          tentativas.push({ rotulo: est.rotulo,
            status: 'pulada (body igual ao da tentativa anterior)', body: primeiroBody });
          return tentarEstrategia(idx + 1, corposVistos);
        }
        corposVistos[chave] = true;
        var todas = [], paginasFeitas = {};
        function pedirPagina(page, primeira) {
          var body = est.corpo(page, primeira);
          return pedirComStatus('/logistics/api/monitoring/get-routes-list',
            { method: 'POST', body: body }).then(function (r) {
            tentativas.push({ rotulo: est.rotulo + ' (page=' + page + ')',
              status: 'HTTP ' + r.status, body: body });
            if (!r.ok) {
              var err = new Error('painel respondeu ' + r.status +
                ' em /logistics/api/monitoring/get-routes-list');
              err.status = r.status; throw err;
            }
            paginasFeitas[page] = true;
            var rotas = (r.json && r.json.routes) || [];
            todas = todas.concat(rotas);
            var pag = (r.json && r.json.pagination) || {};
            var total = pag.totalDocuments;
            var pageSize = Number(body.pageSize) || rotas.length || 50;
            var totalPaginas = total != null && pageSize > 0
              ? Math.min(20, Math.ceil(total / pageSize)) : null;
            var proxima = null;
            if (totalPaginas) {
              for (var p = 1; p <= totalPaginas; p++)
                if (!paginasFeitas[p]) { proxima = p; break; }
            } else if (pag.hasNext && page < 20) proxima = page + 1;
            /* Body exato pode ter vindo de page>1: completa as paginas
               que faltam (inclusive a 1) dentro da mesma estrategia. */
            if (proxima != null && (total == null || todas.length < total || proxima < page))
              return pedirPagina(proxima, false);
            return todas;
          });
        }
        return pedirPagina(est.primeiraPagina, true).then(function (brutas) {
          return finalizar(brutas, est.modo, tentativas, null, est.bodyFiltradoNodo);
        }).catch(function (err) {
          if (err && err.status === 422) return tentarEstrategia(idx + 1, corposVistos);
          err.diag = diagnosticoErroColeta({ estacao: estacao, tipoNodo: tipoNodo,
            modo: est.modo, bodyFiltradoNodo: est.bodyFiltradoNodo,
            capturadasPagina: estado.rotasPagina.length,
            contagens: { antes: 0, aposNodo: 0, aposCheckpoint: 0, aposCarrier: 0 } },
            tentativas);
          throw err;
        });
      }
      return tentarEstrategia(0, {});
    }

    /* Outros reportes: comportamento anterior, sem cascata. */
    var todas = [], page = 1, pageSize = 200;
    var modo = 'padrao-sem-xpt';
    var retryExatoFeito = false;
    function passo() {
      var corpo;
      if (modo === 'exato') {
        corpo = corpoRotasExato(estado.tplRotas, estacao, pageSize);
      } else if (modo === 'exato-paginado') {
        corpo = corpoRotasExato(estado.tplRotas, estacao, pageSize);
        corpo.page = page;
      } else {
        corpo = corpoRotas(estado.tplRotas, estacao, page, pageSize, false, modo);
      }
      return pedir('/logistics/api/monitoring/get-routes-list', { method: 'POST', body: corpo })
        .then(function (json) {
          var rotas = (json && json.routes) || [];
          todas = todas.concat(rotas);
          var pag = (json && json.pagination) || {};
          var total = pag.totalDocuments;
          if (pag.hasNext && page < 20 && (total == null || todas.length < total)) {
            if (modo === 'exato') modo = 'exato-paginado';
            page++; return passo();
          }
          return todas;
        })
        .catch(function (err) {
          if (err && err.status === 422 && !retryExatoFeito && page === 1) {
            retryExatoFeito = true; modo = 'exato'; todas = []; page = 1;
            return passo();
          }
          if (!(err && err.status === 422) && pageSize > 50 && page === 1) {
            pageSize = 50; todas = []; return passo();
          }
          throw err;
        });
    }
    return passo().then(function (brutasReplay) {
      return finalizar(brutasReplay, retryExatoFeito ? 'exato' : modo, [], null);
    });
  }
  function coletarMetricas(estacao) {
    return pedir('/logistics/api/monitoring/get-routes-metrics-summaries',
      { method: 'POST', body: corpoMetricas(estado.tplMetricas, estacao) });
  }
  function pontuarDetalhes(dets, rota) {
    var qtd = somaQuantidadeDetalhes(dets);
    var alvo = Number(rota.falhas) || 0;
    var diag = dets.diagnostico || {};
    var semCase = diag.semCaseTypeQuantidade || 0;
    var desconhecidos = diag.desconhecidos || 0;
    var pontos = 0;
    if (qtd === alvo && alvo > 0) pontos += 10000;
    pontos -= Math.abs(qtd - alvo) * 1000;
    pontos -= semCase * 500;          /* Outro motivo: variante suja */
    pontos -= desconhecidos * 250;
    pontos += (diag.reais || 0) * 100;
    pontos -= (diag.excedentesQuantidade || 0) * 5;
    if (dets.length) pontos += 25;
    return pontos;
  }
  function respostaLimpa(dets, rota) {
    var diag = dets.diagnostico || {};
    return somaQuantidadeDetalhes(dets) === (Number(rota.falhas) || 0) &&
      dets.length > 0 && !(diag.semCaseTypeQuantidade || 0) && !(diag.desconhecidos || 0);
  }
  function detalheRota(rota, opcoes) {
    var q = estado.tplDetalheQuery || {};
    var site = q.siteId || 'MLB';
    /* v33 (EMS9 128 IDs de 151, SPR9 motivos 58 de 61): all sozinho
       fecha a QUANTIDADE via reconciliacao packages>1, mas faltam os
       detalhes/IDs individuais que a variante omitida traz. Ordem
       all -> omitido -> retryable, e so para quando quantidade E
       numero de detalhes fecham sem reconciliacao. */
    var variantes = ['all', null, 'retryable'];
    var tentativas = [], jsons = [], algumOk = false, rateLimit = false;
    var pausa429 = opcoes && opcoes.pausa429Ms != null ? opcoes.pausa429Ms : 5000;
    function esperar(ms) {
      return new Promise(function (res) { setTimeout(res, ms); });
    }
    function buscarUma(aba, jaTentou429) {
      var url = '/logistics/api/monitoring-route/route-detail?routeId=' +
        encodeURIComponent(rota.id) + '&siteId=' + encodeURIComponent(site) +
        (aba == null ? '' : '&failedRoutesTab=' + encodeURIComponent(aba));
      return pedirComStatus(url).then(function (r) {
        if (r.status === 429 && !jaTentou429) {
          tentativas.push({ aba: aba == null ? '(omitido)' : aba, status: 429,
            brutos: 0, mantidos: 0, quantidade: 0,
            erro: 'HTTP 429 — pausando ' + Math.round(pausa429 / 1000) + 's e tentando 1x' });
          return esperar(pausa429).then(function () { return buscarUma(aba, true); });
        }
        if (r.status === 429) rateLimit = true;
        var dets = r.ok ? mapearDetalhes(r.json, rota, opcoes) : [];
        var diag = dets.diagnostico || {};
        tentativas.push({ aba: aba == null ? '(omitido)' : aba, status: r.status,
          brutos: diag.brutos || 0, mantidos: dets.length,
          quantidade: somaQuantidadeDetalhes(dets),
          excedentes: diag.excedentes || 0,
          excedentesQuantidade: diag.excedentesQuantidade || 0,
          semCaseType: diag.semCaseType || 0, reais: diag.reais || 0,
          transferidosExcluidos: diag.transferidosExcluidos || 0,
          canceladosExcluidos: diag.canceladosExcluidos || 0,
          erro: r.ok ? null : 'HTTP ' + r.status });
        if (r.ok) { algumOk = true; jsons.push(r.json); }
      }).catch(function (err) {
        tentativas.push({ aba: aba == null ? '(omitido)' : aba, status: null,
          brutos: 0, mantidos: 0, quantidade: 0,
          erro: err && err.message ? err.message : String(err) });
      });
    }
    function fechou() {
      if (!algumOk) return false;
      var dets = mapearDetalhes(unirDetalhesJsons(jsons), rota, opcoes);
      var alvo = dets.diagnostico && dets.diagnostico.falhasExibidas != null
        ? dets.diagnostico.falhasExibidas : (Number(rota.falhas) || 0);
      var painel = Number(rota.falhasPainel != null ? rota.falhasPainel : rota.falhas) || 0;
      var reconciliados = (dets.diagnostico && dets.diagnostico.quantidadeReconciliada) || 0;
      return somaQuantidadeDetalhes(dets) >= alvo && dets.length >= painel && !reconciliados;
    }
    var cadeia = Promise.resolve(), usadas = [];
    variantes.forEach(function (aba) {
      cadeia = cadeia.then(function () {
        if (rateLimit || fechou()) return null;
        usadas.push(aba == null ? 'omitido' : aba);
        return buscarUma(aba, false);
      });
    });
    /* v34: sem variantes reserva (FAILED/TOC/false/1 etc. so geravam
       rajada de 422 e estouravam 429 no SPR9 27/12). So
       all -> omitido -> retryable. */
    return cadeia.then(function () {
      var dets0 = mapearDetalhes(unirDetalhesJsons(jsons), rota, opcoes);
      var precisaIds = !!(opcoes && opcoes.completarIds);
      if (!precisaIds || rateLimit || !rotaPrecisaCompletarIds(dets0, rota))
        return dets0;
      /* v36: detalhe completo = route-detail sem failedRoutesTab.
         Se a variante omitida ja trouxe stops, reaproveita (sem
         chamada extra); senao chama UMA vez, com mesmo 429. */
      var completo = null;
      jsons.forEach(function (j) {
        if (j && Array.isArray(j.stops) && j.stops.length &&
            (!completo || j.stops.length > completo.stops.length)) completo = j;
      });
      if (completo) {
        completarIdsDetalheCompleto(dets0, completo, rota, opcoes);
        return dets0;
      }
      return buscarUma(null, false).then(function () {
        var dets = mapearDetalhes(unirDetalhesJsons(jsons), rota, opcoes);
        var comp2 = null;
        jsons.forEach(function (j) {
          if (j && Array.isArray(j.stops) && j.stops.length &&
              (!comp2 || j.stops.length > comp2.stops.length)) comp2 = j;
        });
        if (comp2) completarIdsDetalheCompleto(dets, comp2, rota, opcoes);
        else if (dets.diagnostico) dets.diagnostico.completoV36 =
          { tentou: true, adicionados: 0, candidatos: 0, stops: 0,
            related: 0, chavesTransportUnits: [], relatedStatus: [] };
        return dets;
      });
    }).then(function (dets) {
      rota.detalhes = algumOk ? dets : [];
      rota.detalheErro = rateLimit || !algumOk || (!dets.length &&
        !(dets.diagnostico && (dets.diagnostico.transferidosExcluidos ||
          dets.diagnostico.canceladosExcluidos)) &&
        (Number(rota.falhasPainel != null ? rota.falhasPainel : rota.falhas) || 0) > 0);
      if (algumOk) ajustarFalhasRota(rota, dets);
      rota.detalheDiag = {
        escolhida: usadas.length === 1 ? usadas[0] : 'uniao(' + usadas.join('+') + ')',
        capturado: estado.detalheCapturado,
        abaCapturada: estado.abaDetalheCapturada,
        tentativas: tentativas,
        detalhesDiag: dets.diagnostico || null,
        rateLimit: rateLimit,
        erro: rateLimit ? 'HTTP 429 persistiu apos pausa e retry — aguarde alguns minutos e gere de novo'
          : algumOk ? null : 'nenhuma variante respondeu ok' };
      if (rateLimit) estado.rateLimit429 = true;
      return rota;
    });
  }
  function detalhesDasRotas(rotas, aoProgresso, opcoes) {
    var alvos = rotas.filter(function (r) { return r.falhas > 0 && r.id; });
    var i = 0, feitos = 0;
    estado.rateLimit429 = false;
    function uma(rota) {
      if (estado.rateLimit429) {
        rota.detalhes = []; rota.detalheErro = true;
        rota.detalheDiag = { tentativas: [], rateLimit: true,
          erro: 'nao coletado: painel limitou (HTTP 429) — aguarde alguns minutos e gere de novo' };
        feitos++;
        if (aoProgresso) aoProgresso(feitos, alvos.length);
        return Promise.resolve();
      }
      return detalheRota(rota, opcoes).catch(function (err) {
        rota.detalhes = []; rota.detalheErro = true;
        rota.detalheDiag = rota.detalheDiag || { tentativas: [],
          erro: err && err.message ? err.message : String(err) };
      }).then(function () {
        feitos++;
        if (aoProgresso) aoProgresso(feitos, alvos.length);
      });
    }
    if (!alvos.length) return Promise.resolve(rotas);
    /* v33 anti-429: 1 rota por vez + pausa de 400ms entre rotas
       (buscar omitido quando faltam detalhes aumenta as chamadas). */
    var pausa = opcoes && opcoes.pausaEntreRotasMs != null ? opcoes.pausaEntreRotasMs : 400;
    function trabalhador() {
      if (i >= alvos.length) return Promise.resolve();
      var ultima = i === alvos.length - 1;
      return uma(alvos[i++]).then(function () {
        if (ultima || estado.rateLimit429 || !pausa) return null;
        return new Promise(function (res) { setTimeout(res, pausa); });
      }).then(trabalhador);
    }
    return trabalhador().then(function () { return rotas; });
  }
  function capturaDetalhe() {
    return { capturado: !!estado.detalheCapturado, valor: estado.abaDetalheCapturada };
  }
  return { estado: estado, armar: armar, desarmar: desarmar, pronto: pronto,
    capturaDetalhe: capturaDetalhe,
    coletarRotas: coletarRotas, coletarMetricas: coletarMetricas,
    detalheRota: detalheRota, detalhesDasRotas: detalhesDasRotas };
}

/* ================= interface ================= */
function unidadeDe(estacao) {
  if (estacao === 'SPR9') return 'EPR10 – Paranavaí';
  if (estacao === 'SPR2') return 'EPR14';
  if (estacao === 'SPR6') return 'SPR6 – Maringá';
  return estacao;
}
function iniciarUI() {
  var antigo = document.getElementById('rd-box');
  if (antigo) antigo.remove();
  var box = document.createElement('div');
  box.id = 'rd-box';
  box.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;width:380px;' +
    'max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;background:#111;' +
    'color:#fff;border:2px solid #e0245e;border-radius:14px;padding:14px;' +
    'font:14px system-ui,sans-serif;box-shadow:0 8px 32px rgba(0,0,0,.6)';
  box.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;position:sticky;top:-14px;z-index:5;background:#111;padding:14px 0 8px;margin:-14px 0 0">' +
    '<b style="font-size:16px">🚀 Reporte Direto</b>' +
    '<button id="rd-fechar" style="background:#333;color:#fff;border:0;border-radius:8px;padding:4px 10px;cursor:pointer">✕</button></div>' +
    '<p id="rd-status" style="background:#1d1d1d;border:1px solid #e0245e;border-radius:10px;padding:10px;margin:10px 0">' +
    '⏳ <b>Troque de aba uma vez</b> no painel (Todas as rotas ⇄ Rotas com Falhas) e ' +
    '<b>abra uma rota com insucesso</b> (clique numa rota/motivo em Rotas com Falhas), sem apertar F5. ' +
    'É só pra eu pegar a chamada da página do jeito certo. Depois é um clique. ' +
    'Na <b>SMS2</b>, deixe o filtro <b>Tipo de Nodo</b> na base que você quer ' +
    '(SC = Dourados, XPT = EMS9 Ponta Porã; na SDF1, SC = Brasília, XPT = EDF3 Planaltina) antes de trocar de aba.</p>' +
    '<label>Base<br><select id="rd-estacao" style="width:100%;padding:8px;border-radius:8px;margin:4px 0 8px">' +
    '<option value="SPR9">SPR9 (Paranavaí · EPR10)</option>' +
    '<option value="SPR6">SPR6 (Maringá)</option>' +
    '<option value="SPR2">SPR2 (EPR14)</option>' +
    '<option value="SMR1">SMR1 (Cuiabá)</option>' +
    '<option value="SMS2SC">SMS2 · SC (Dourados)</option>' +
    '<option value="SMS2EMS9">SMS2 · EMS9 XPT (Ponta Porã)</option>' +
    '<option value="SDF1SC">SDF1 · SC (Brasília)</option>' +
    '<option value="SDF1EDF3">SDF1 · EDF3 XPT (Planaltina)</option>' +
    '<option value="OUTRA">Outra estação…</option></select></label>' +
    '<input id="rd-outra" placeholder="Ex.: SMR1" style="display:none;width:100%;padding:8px;border-radius:8px;margin:0 0 8px;box-sizing:border-box">' +
    '<label>Reporte<br><select id="rd-tipo" style="width:100%;padding:8px;border-radius:8px;margin:4px 0 8px">' +
    '<option value="motoristas">Motoristas (lista do dia)</option>' +
    '<option value="ranking">Ranking DS</option>' +
    '<option value="monitoramento">Monitoramento</option>' +
    '<option value="finalspr6">Final SPR6 (Maringá)</option>' +
    '<option value="finalspr2">Final SPR2 (Siqueira Campos)</option>' +
    '<option value="finalsmr1">Final SMR1 (Cuiabá)</option>' +
    '<option value="ids">IDs das rotas</option>' +
    '<option value="idsinsucessos">IDs de insucessos do dia</option>' +
    '<option value="matriz">Matriz de Fechamento</option></select></label>' +
    '<label id="rd-lista-wrap"><span id="rd-lista-label">Lista do dia ou reporte anterior (clusters A9, B5 — ou cole o reporte e acrescente clusters extras em linhas abaixo, ex. não atribuídas)</span><br>' +
    '<textarea id="rd-lista" rows="4" placeholder="A9, A12, B5 — ou cole o reporte anterior e, se precisar, clusters extras em linhas abaixo" ' +
    'style="width:100%;padding:8px;border-radius:8px;margin:4px 0 8px;box-sizing:border-box"></textarea></label>' +
    '<label>Responsável<br><input id="rd-resp" value="Bruno" ' +
    'style="width:100%;padding:8px;border-radius:8px;margin:4px 0 10px;box-sizing:border-box"></label>' +
    '<button id="rd-gerar" disabled style="width:100%;background:#555;color:#fff;font-weight:700;' +
    'border:0;border-radius:10px;padding:12px;cursor:pointer;font-size:15px">Aguardando trocar de aba…</button>' +
    '<p id="rd-conf" style="margin:10px 0 0"></p>' +
    '<pre id="rd-diag" style="display:none;max-height:180px;overflow:auto;white-space:pre-wrap;word-break:break-word;background:#1d1d1d;' +
    'border:1px solid #555;border-radius:10px;padding:10px;margin:10px 0 0;font-size:12px"></pre>' +
    '<button id="rd-copiar-diag" style="display:none;position:sticky;bottom:56px;z-index:4;width:100%;background:#333;color:#fff;font-weight:700;' +
    'border:1px solid #e0245e;border-radius:10px;padding:10px;cursor:pointer;margin-top:8px">Copiar diagnóstico dos detalhes</button>' +
    '<textarea id="rd-resultado" rows="14" readonly style="display:none;width:100%;margin-top:10px;' +
    'padding:8px;border-radius:8px;box-sizing:border-box"></textarea>' +
    '<button id="rd-copiar" style="display:none;position:sticky;bottom:0;z-index:4;width:100%;background:#e0245e;' +
    'color:#fff;font-weight:700;border:0;border-radius:10px;padding:12px;cursor:pointer;margin-top:8px">Copiar reporte</button>' +
    '<p style="color:#aaa;font-size:12px;margin:10px 0 0">Lê direto dos dados do painel logado. ' +
    'Confira os números antes de enviar — eles mudam ao vivo.</p>';
  document.body.appendChild(box);

  function el(id) { return document.getElementById(id); }
  var coletor = criarColetor(window, function () { atualizarStatus(); });
  function atualizarStatus() {
    if (coletor.pronto()) {
      var cap = coletor.capturaDetalhe();
      el('rd-status').innerHTML = '✅ <b>Pronto!</b> Escolha a base e o reporte e aperte Gerar.' +
        (cap.capturado
          ? '<br>Detalhe capturado da página: failedRoutesTab=' +
            (cap.valor == null ? '(omitido)' : cap.valor) + '.'
          : '<br>⚠️ Pra motivos certos, <b>abra uma rota com insucesso</b> em Rotas com Falhas ' +
            'antes de gerar (captura o failedRoutesTab da página).') +
        '<br>Rotas capturadas da página: <b>' + coletor.estado.rotasPagina.length +
        '</b> (deixe Todas as rotas sem filtro e troque de aba pra capturar as No XPT visíveis).';
      var g = el('rd-gerar');
      g.disabled = false; g.style.background = '#e0245e'; g.textContent = 'Gerar reporte';
    }
  }
  coletor.armar();
  atualizarStatus();
  el('rd-fechar').onclick = function () { coletor.desarmar(); box.remove(); };
  el('rd-estacao').onchange = function () {
    el('rd-outra').style.display = this.value === 'OUTRA' ? 'block' : 'none';
  };
  el('rd-tipo').onchange = function () {
    el('rd-lista-wrap').style.display =
      (this.value === 'motoristas' || this.value === 'matriz') ? 'block' : 'none';
    el('rd-lista-label').textContent = this.value === 'matriz'
      ? 'Cluster ou nome do motorista (ex.: S6, S6_AM1 ou nome do motorista)'
      : 'Lista do dia ou reporte anterior (clusters A9, B5 — ou cole o reporte e acrescente clusters extras em linhas abaixo, ex. não atribuídas)';
    el('rd-lista').placeholder = this.value === 'matriz'
      ? 'S6_AM1 — ou o nome do motorista'
      : 'A9, A12, B5 — ou cole o reporte anterior e, se precisar, clusters extras em linhas abaixo';
    if (this.value === 'finalspr6') el('rd-estacao').value = 'SPR6';
    if (this.value === 'finalspr2') el('rd-estacao').value = 'SPR2';
    if (this.value === 'finalsmr1') el('rd-estacao').value = 'SMR1';
  };
  el('rd-copiar').onclick = function () {
    var t = el('rd-resultado');
    t.select();
    if (navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(t.value);
    else document.execCommand('copy');
    el('rd-copiar').textContent = 'Copiado ✅';
    setTimeout(function () { el('rd-copiar').textContent = 'Copiar reporte'; }, 2000);
  };
  el('rd-copiar-diag').onclick = function () {
    var txt = el('rd-diag').textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
    el('rd-copiar-diag').textContent = 'Diagnóstico copiado ✅';
    setTimeout(function () { el('rd-copiar-diag').textContent = 'Copiar diagnóstico dos detalhes'; }, 2000);
  };
  el('rd-gerar').onclick = function () {
    var tipo = el('rd-tipo').value;
    var baseSel = el('rd-estacao').value;
    var tipoNodo = (baseSel === 'SMS2SC' || baseSel === 'SDF1SC') ? 'SC' : (baseSel === 'SMS2EMS9' || baseSel === 'SDF1EDF3') ? 'XPT' : null;
    var estacao = baseSel === 'OUTRA'
      ? el('rd-outra').value.trim().toUpperCase()
      : (baseSel === 'SMS2SC' || baseSel === 'SMS2EMS9') ? 'SMS2' : (baseSel === 'SDF1SC' || baseSel === 'SDF1EDF3') ? 'SDF1' : baseSel;
    if (estacao === 'EMS9') { estacao = 'SMS2'; tipoNodo = 'XPT'; }
    if (estacao === 'EDF3') { estacao = 'SDF1'; tipoNodo = 'XPT'; }
    var estacaoExibicao = tipoNodo === 'XPT'
      ? (estacao === 'SMS2' ? 'EMS9' : estacao === 'SDF1' ? 'EDF3' : estacao) : estacao;
    if (tipo === 'finalspr6') estacao = 'SPR6';
    if (tipo === 'finalspr2') estacao = 'SPR2';
    if (tipo === 'finalsmr1') estacao = 'SMR1';
    if (!estacao) { el('rd-conf').textContent = '⚠️ Digite a estação.'; return; }
    var btn = el('rd-gerar');
    btn.disabled = true; btn.textContent = 'Coletando dados da ' + estacao + '…';
    el('rd-conf').textContent = '';
    el('rd-diag').style.display = 'none'; el('rd-copiar-diag').style.display = 'none';
    var interpretadoMot = tipo === 'motoristas'
      ? interpretarListaMotoristas(el('rd-lista').value) : null;
    var listaMatriz = tipo === 'matriz' ? parseLista(el('rd-lista').value) : [];
    if (tipo === 'matriz' && !listaMatriz.length) {
      el('rd-conf').textContent = '⚠️ Digite o cluster ou o nome do motorista pra Matriz.';
      return;
    }
    var coletaDiagAtual = null;
    coletor.coletarRotas(estacao, { manterXpt: tipo === 'motoristas' || tipoNodo === 'XPT', tipoNodo: tipoNodo,
      cascata: true, /* v28: todos os reportes */
      pedidos: interpretadoMot ? interpretadoMot.lista : listaMatriz }).then(function (rotas) {
      coletaDiagAtual = rotas.coletaDiag || null;
      if (!rotas.length) {
        var erroZero = new Error('nenhuma rota BRAVOX voltou da ' + estacao +
          (tipoNodo ? ' (' + tipoNodo + ')' : '') + ' — confira a base escolhida');
        erroZero.diag = diagnosticoErroColeta(coletaDiagAtual);
        throw erroZero;
      }
      var totais = totaisDe(rotas);
      function progresso(feitos, total) {
        btn.textContent = 'Detalhes dos insucessos… ' + feitos + '/' + total;
      }
      if (tipo === 'ids') {
        return { texto: gerarIDs(rotas), conf: '✅ ' + rotas.length + ' rotas da ' + estacao + '.',
          diag: diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) };
      }
      if (tipo === 'monitoramento') {
        var metricasBrutas = null, erroMetricas = null;
        var pMetricas = coletor.coletarMetricas(estacao).then(function (m) {
          metricasBrutas = m;
        }).catch(function (err) {
          erroMetricas = err && err.message ? err.message : String(err);
        });
        return coletor.detalhesDasRotas(rotas, progresso,
          { incluirCanceladosNaoReversiveis: true, completarIds: true }).then(function () {
          return pMetricas;
        }).then(function () {
          var contDet = motivosMonitoramentoDeDetalhes(rotas);
          var somaDet = Object.keys(contDet).reduce(function (s, m) { return s + contDet[m]; }, 0);
          var rotasComErro = rotas.filter(function (r) { return r.detalheErro; }).length;
          var diag = diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) + '\n\n' +
            diagnosticoMetricas(metricasBrutas, erroMetricas);
          var leitura = ' Leitura ' + new Date().toLocaleTimeString('pt-BR') + ', confira ao colar.';
          /* Detalhes sao a fonte principal. Metricas so entram se os
             detalhes falharem de vez (soma zero com insucesso no painel)
             e as metricas trouxerem algum motivo. */
          if (somaDet > 0 || totais.falhas === 0) {
            var totaisDet = totaisDe(rotas); totaisDet.falhas = rotas.reduce(function(s,r){return s+(Number(r.falhasPainel!=null?r.falhasPainel:r.falhas)||0);},0);
            var conf = conferencia(somaDet, totaisDet.falhas).linha +
              ' (motivos pelo detalhe das rotas)';
            if (rotasComErro) conf += ' ⚠️ ' + rotasComErro +
              ' rota(s) sem detalhe de motivos — confira a divergência antes de enviar.';
            return { texto: gerarMonitoramento(estacaoExibicao, totaisDet, contDet),
              conf: conf + leitura, diag: diag };
          }
          var contMet = motivosDeMetricas(metricasBrutas);
          var somaMet = Object.keys(contMet).reduce(function (s, m) { return s + contMet[m]; }, 0);
          if (somaMet > 0) {
            return { texto: gerarMonitoramento(estacaoExibicao, totais, contMet),
              conf: conferencia(somaMet, totais.falhas).linha +
                ' ⚠️ Detalhes das rotas falharam; motivos vieram das métricas (fallback).' + leitura,
              diag: diag };
          }
          return { texto: gerarMonitoramento(estacaoExibicao, totais, contDet),
            conf: conferencia(somaDet, totais.falhas).linha +
              ' ⚠️ Nem detalhes nem métricas trouxeram motivos — não envie sem conferir.' + leitura,
            diag: diag };
        });
      }
      if (tipo === 'motoristas') {
        var interpretado = interpretadoMot;
        var anteriorTxt = interpretado.anteriorTxt;
        var lista = interpretado.lista;
        var sel = filtrarLista(rotas, lista);
        if (lista.length && !sel.rotas.length) {
          var erroLista = new Error('nenhuma rota da lista foi achada na ' + estacao + ': ' + lista.join(', '));
          erroLista.diag = diagnosticoErroColeta(coletaDiagAtual);
          throw erroLista;
        }
        return coletor.detalhesDasRotas(sel.rotas, progresso).then(function () {
          var somaDet = sel.rotas.reduce(function (s, r) { return s + somaQuantidadeDetalhes(r.detalhes); }, 0);
          var somaFal = sel.rotas.reduce(function (s, r) { return s + r.falhas; }, 0);
          var conf = conferencia(somaDet, somaFal).linha;
          if (sel.faltando.length) conf += ' ⚠️ Não achei: ' + sel.faltando.join(', ') + '.';
          if (rotas.coletaDiag && rotas.coletaDiag.aviso) conf += ' ' + rotas.coletaDiag.aviso;
          return { texto: gerarMotoristas(sel.rotas, estacaoExibicao, el('rd-resp').value.trim(), anteriorTxt),
            conf: conf, diag: diagnosticoColeta(rotas, lista, sel) + '\n\n' +
              diagnosticoDetalhes(sel.rotas, coletor.capturaDetalhe()) };
        });
      }
      if (tipo === 'idsinsucessos') {
        return coletor.detalhesDasRotas(rotas, progresso, { idsInsucessos: true, completarIds: true }).then(function () {
          var texto = gerarIDsInsucessos(rotas);
          var nIds = texto ? texto.split('\n').filter(function (l) {
            return /^\d+ - /.test(l);
          }).length : 0;
          var rotasComErro = rotas.filter(function (r) { return r.detalheErro; }).length;
          var totalPainel = rotas.reduce(function (s, r) {
            return s + (Number(r.falhasPainel != null ? r.falhasPainel : r.falhas) || 0); }, 0);
          var confIds = nIds >= totalPainel
            ? '✅ ' + nIds + ' ID(s) únicos = ' + totalPainel + ' insucesso(s) do painel da ' + estacao + '.'
            : '⚠️ ' + nIds + ' ID(s) únicos de ' + totalPainel + ' insucesso(s) do painel da ' +
              estacao + ' — faltam ' + (totalPainel - nIds) + ', confira antes de enviar.';
          return { texto: texto,
            conf: confIds + ' ' +
              'Leitura ' + new Date().toLocaleTimeString('pt-BR') + ', confira ao colar.' +
              (rotasComErro ? ' ⚠️ ' + rotasComErro + ' rota(s) sem detalhe — confira antes de enviar.' : ''),
            diag: diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) };
        });
      }
      if (tipo === 'matriz') {
        var selMatriz = filtrarLista(rotas, listaMatriz);
        if (selMatriz.rotas.length > 1) {
          var comFalha = selMatriz.rotas.filter(function (r) { return r.falhas > 0; });
          if (comFalha.length) selMatriz.rotas = comFalha;
        }
        if (!selMatriz.rotas.length)
          throw new Error('nenhuma rota da Matriz foi achada na ' + estacao + ': ' +
            listaMatriz.join(', '));
        return coletor.detalhesDasRotas(selMatriz.rotas, progresso,
          { incluirCanceladosNaoReversiveis: true, completarIds: true }).then(function () {
          var somaDet = selMatriz.rotas.reduce(function (s, r) {
            return s + somaQuantidadeDetalhes(r.detalhes); }, 0);
          var somaFal = selMatriz.rotas.reduce(function (s, r) { return s + r.falhas; }, 0);
          var conf = conferencia(somaDet, somaFal).linha;
          if (selMatriz.faltando.length)
            conf += ' ⚠️ Não achei: ' + selMatriz.faltando.join(', ') + '.';
          return { texto: gerarMatriz(selMatriz.rotas), conf: conf,
            diag: diagnosticoDetalhes(selMatriz.rotas, coletor.capturaDetalhe()) };
        });
      }
      if (tipo === 'ranking') {
        /* v35: Ranking igual Monitoramento — cancelado nao reversivel
           (VL1 INACCESSIBLE, J9 BAD_ADDRESS) conta no painel (60 -> 62).
           Motoristas mantem CANCELLED fora. */
        return coletor.detalhesDasRotas(rotas, progresso,
          { incluirCanceladosNaoReversiveis: true }).then(function () {
          var somaDet = rotas.reduce(function (s, r) { return s + somaQuantidadeDetalhes(r.detalhes); }, 0);
          return { texto: gerarRanking(rotas, unidadeDe(estacaoExibicao)),
            conf: conferencia(somaDet, totais.falhas).linha, diag: diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) };
        });
      }
      if (tipo === 'finalsmr1') {
        return coletor.detalhesDasRotas(rotas, progresso,
          { incluirCanceladosNaoReversiveis: true, completarIds: true }).then(function () {
          var totaisDet = totaisDe(rotas); totaisDet.falhas = rotas.reduce(function(s,r){return s+(Number(r.falhasPainel!=null?r.falhasPainel:r.falhas)||0);},0);
          var somaDet = rotas.reduce(function (s, r) { return s + somaQuantidadeDetalhes(r.detalhes); }, 0);
          var dsFinal = totaisDet.pacotes ? totaisDet.entregues / totaisDet.pacotes * 100 : 0;
          return { texto: gerarFinalSMR1(rotas, totaisDet),
            conf: conferencia(somaDet, totaisDet.falhas).linha +
              (dsFinal < 99 ? ' ✍️ Preencha o MOTIVO DO DS antes de enviar.' : '') +
              (totaisDet.emAndamento ? ' ⚠️ Ainda há ' + totaisDet.emAndamento + ' rota(s) em andamento.' : ''),
            diag: diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) };
        });
      }
      /* finalspr6 */
      return coletor.detalhesDasRotas(rotas, progresso,
        { incluirCanceladosNaoReversiveis: true, completarIds: true }).then(function () {
        var somaDet = rotas.reduce(function (s, r) { return s + somaQuantidadeDetalhes(r.detalhes); }, 0);
        return { texto: gerarFinalSPR6(rotas, totais, estacao),
          conf: conferencia(somaDet, totais.falhas).linha +
            (totais.emAndamento ? ' ⚠️ Ainda há ' + totais.emAndamento + ' rota(s) em andamento.' : ''),
          diag: diagnosticoDetalhes(rotas, coletor.capturaDetalhe()) };
      });
    }).then(function (res) {
      /* v23: tentativas da coleta e aviso de fallback (Motoristas/IDs insucessos),
         nao so no Motoristas. */
      if (coletaDiagAtual && coletaDiagAtual.aviso &&
          res.conf.indexOf(coletaDiagAtual.aviso) < 0)
        res.conf += ' ' + coletaDiagAtual.aviso;
      if (coletaDiagAtual && coletaDiagAtual.tentativas &&
          coletaDiagAtual.tentativas.length &&
          (!res.diag || res.diag.indexOf('Tentativas da coleta') < 0))
        res.diag = diagnosticoErroColeta(coletaDiagAtual) +
          (res.diag ? '\n\n' + res.diag : '');
      if (res.diag && /HTTP 429/.test(res.diag) && !/429/.test(res.conf))
        res.conf += ' ⚠️ Painel limitou as chamadas (429) — aguarde alguns minutos e gere de novo pra completar.';
      if (res.diag && /AVISO=IDs repetidos/.test(res.diag) && !/IDs repetidos/.test(res.conf))
        res.conf += ' ⚠️ IDs repetidos no painel nesta coleta — conferir rota antes de enviar.';
      el('rd-resultado').value = res.texto;
      el('rd-resultado').style.display = 'block';
      el('rd-copiar').style.display = 'block';
      el('rd-conf').textContent = res.conf;
      if (res.diag) {
        el('rd-diag').textContent = (/AVISO=IDs repetidos/.test(res.diag||'') ? '⚠️ AVISO: IDs repetidos no painel, conferir rota\n\n' : '') + res.diag;
        el('rd-diag').style.display = 'block';
        el('rd-copiar-diag').style.display = 'block';
      }
      el('rd-conf').scrollIntoView({ block: 'nearest' });
    }).catch(function (err) {
      el('rd-conf').textContent = '⛔ ' + (err && err.message ? err.message : err) +
        ' — troque de aba de novo e tente outra vez.';
      var diagErro = (err && err.diag) || diagnosticoErroColeta(
        coletaDiagAtual || { estacao: estacao, tipoNodo: tipoNodo, modo: 'erro-antes-da-coleta',
          contagens: { antes: 0, aposNodo: 0, aposCheckpoint: 0, aposCarrier: 0 } });
      el('rd-diag').textContent = diagErro;
      el('rd-diag').style.display = 'block';
      el('rd-copiar-diag').style.display = 'block';
    }).then(function () {
      btn.disabled = false; btn.textContent = 'Gerar reporte';
    });
  };
}

var API = { dois: dois, fmtPct: fmtPct, primeiroSegundo: primeiroSegundo,
  motivoDeCaseType: motivoDeCaseType, motivosDeMetricas: motivosDeMetricas,
  achatarMetricas: achatarMetricas, diagnosticoMetricas: diagnosticoMetricas,
  motivosMonitoramentoDeDetalhes: motivosMonitoramentoDeDetalhes,
  mapearRota: mapearRota, mapearDetalhes: mapearDetalhes, orhMinutos: orhMinutos, fmtOrh: fmtOrh,
  parseLista: parseLista, casaItem: casaItem, filtrarLista: filtrarLista,
  gerarMotoristas: gerarMotoristas, gerarRanking: gerarRanking,
  parseReporteAnterior: parseReporteAnterior, detalhesComRevertidos: detalhesComRevertidos,
  ehReporteAnterior: ehReporteAnterior, interpretarListaMotoristas: interpretarListaMotoristas,
  diagnosticoColeta: diagnosticoColeta, mapearRota: mapearRota, filtrarLista: filtrarLista,
  gerarFinalSPR6: gerarFinalSPR6, gerarFinalSMR1: gerarFinalSMR1, motivoSMR1: motivoSMR1,
  gerarMonitoramento: gerarMonitoramento, gerarIDs: gerarIDs,
  gerarIDsInsucessos: gerarIDsInsucessos, gerarMatriz: gerarMatriz, motivoPainel: motivoPainel,
  detalheEnvioCancelado: detalheEnvioCancelado,
  detalheCanceladoIncluivelIds: detalheCanceladoIncluivelIds,
  totaisDe: totaisDe, conferencia: conferencia, limparCheckpoints: limparCheckpoints,
  corpoRotas: corpoRotas, corpoRotasExato: corpoRotasExato, corpoRotasPadrao: corpoRotasPadrao,
  resumoCorpoColeta: resumoCorpoColeta, diagnosticoTentativasColeta: diagnosticoTentativasColeta,
  diagnosticoErroColeta: diagnosticoErroColeta, carrierBravox: carrierBravox, sinaisNodoRota: sinaisNodoRota,
  corpoMetricas: corpoMetricas, destinoCapturadoBate: destinoCapturadoBate,
  corpoCapturadoSemSubset: corpoCapturadoSemSubset, formaDestinoSegura: formaDestinoSegura,
  rotaDoTipoNodo: rotaDoTipoNodo, criarColetor: criarColetor,
  mesclarRotasCapturadas: mesclarRotasCapturadas,
  contagemDeDetalhes: contagemDeDetalhes, somaQuantidadeDetalhes: somaQuantidadeDetalhes,
  diagnosticoDetalhes: diagnosticoDetalhes, listaDetalhesBruta: listaDetalhesBruta,
  unirDetalhesJsons: unirDetalhesJsons, extrasDetalhe: extrasDetalhe,
  selecionarDetalhesSemExcesso: selecionarDetalhesSemExcesso,
  reconciliarQuantidades: reconciliarQuantidades,
  caseTypeConhecido: caseTypeConhecido, parseParada: parseParada,
  detalheReal: detalheReal, detalhePNR: detalhePNR, rotulosParadas: rotulosParadas,
  detalheAmbulancia: detalheAmbulancia, detalheCancelado: detalheCancelado,
  detalheFalhaSemCase: detalheFalhaSemCase, motivoFalhaSemCase: motivoFalhaSemCase,
  falhasExibidasDe: falhasExibidasDe,
  completarIdsDetalheCompleto: completarIdsDetalheCompleto,
  rotaPrecisaCompletarIds: rotaPrecisaCompletarIds,
  ajustarFalhasRota: ajustarFalhasRota };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
function instalarBotaoFlutuante(){if(!document.body||document.getElementById('rd-botao-flutuante'))return;var b=document.createElement('button');b.id='rd-botao-flutuante';b.type='button';b.textContent='🚀 Reporte Direto v62';b.style.cssText='position:fixed;right:18px;bottom:18px;z-index:2147483646;background:#111;color:#fff;border:2px solid #e0245e;border-radius:999px;padding:10px 16px;font:700 14px system-ui;box-shadow:0 6px 24px rgba(0,0,0,.45);cursor:pointer';b.onclick=function(){var a=document.getElementById('rd-box');if(a){a.scrollIntoView();return;}iniciarUI();};document.body.appendChild(b);}
if(typeof document!=='undefined'&&typeof location!=='undefined'&&/adminml\.com$/.test(location.hostname)){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',instalarBotaoFlutuante);else instalarBotaoFlutuante();}
})();
