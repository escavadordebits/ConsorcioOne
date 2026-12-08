const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 8080;
const API_KEY = process.env.API_KEY || 'c7contempla_secret_key';
const SESSIONS_BASE_DIR = process.env.SESSIONS_DIR || path.join(__dirname, 'sessions');

// Suporte completo a CORS e Chrome Private Network Access (permite chamadas de HTTPS/Netlify para localhost:8080 e ngrok)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, apikey, ngrok-skip-browser-warning');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});
app.use(cors({ origin: '*' }));
app.use(express.json());

// Inicia o servidor HTTP IMEDIATAMENTE para que a porta 8080 fique aberta
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================================`);
  console.log(`🚀 Evolution API Gateway (Baileys) rodando na porta ${PORT}`);
  console.log(`🔑 API Key Padrão: ${API_KEY}`);
  console.log(`📡 URL Local: http://localhost:${PORT}`);
  console.log(`====================================================`);
});

// Helper para consultar o túnel ativo do ngrok local (porta 4040)
function getActiveNgrokUrl() {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:4040/api/tunnels', { timeout: 1500 }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          const httpsTunnel = (parsed.tunnels || []).find(t => t.proto === 'https') || (parsed.tunnels || [])[0];
          resolve(httpsTunnel ? httpsTunnel.public_url : null);
        } catch (e) {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// Endpoint raiz / healthcheck para Railway, Render e monitoramento
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'C7 Contempla WhatsApp Gateway (Evolution API)',
    port: PORT,
    timestamp: new Date().toISOString()
  });
});

// Endpoint de saúde / ping imediato + descoberta automática da URL atual do ngrok
app.get('/ping', async (req, res) => {
  const publicUrl = await getActiveNgrokUrl();
  res.json({
    status: 'ok',
    localUrl: `http://localhost:${PORT}`,
    publicUrl: publicUrl || null,
    timestamp: new Date().toISOString()
  });
});

app.get('/tunnel-info', async (req, res) => {
  const publicUrl = await getActiveNgrokUrl();
  res.json({
    status: 'ok',
    localUrl: `http://localhost:${PORT}`,
    publicUrl: publicUrl || null
  });
});

// Auth middleware para endpoints de instância e mensagem
const authMiddleware = (req, res, next) => {
  const reqApiKey = req.headers['apikey'] || req.query.apikey;
  if (API_KEY && reqApiKey && reqApiKey !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized: Invalid API Key' });
  }
  next();
};

app.use(authMiddleware);

// Carregamento lazy do Baileys para não travar a inicialização do Node
let baileysModule = null;
let qrcodeModule = null;

function loadBaileys() {
  if (!baileysModule) {
    baileysModule = require('@whiskeysockets/baileys');
  }
  if (!qrcodeModule) {
    qrcodeModule = require('qrcode');
  }
  return { baileys: baileysModule, qrcode: qrcodeModule };
}

const instances = {};

// Logger silencioso
const silentLogger = {
  level: 'silent',
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => silentLogger
};

// Evita que timeouts internos assíncronos do Baileys (ex: uploadPreKeysToServerIfRequired) derrubem o processo Node
process.on('unhandledRejection', (err) => {
  console.warn('[Gateway] Aviso assíncrono ignorado:', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.warn('[Gateway] Exceção capturada:', err?.message || err);
});

const instanceCreationLocks = {};

async function getOrCreateInstance(instanceName) {
  if (instances[instanceName]) {
    return instances[instanceName];
  }
  if (instanceCreationLocks[instanceName]) {
    return instanceCreationLocks[instanceName];
  }

  const createPromise = (async () => {
    const { baileys, qrcode } = loadBaileys();
    const { default: makeWASocket, DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion, Browsers } = baileys;

    const authDir = path.join(SESSIONS_BASE_DIR, instanceName);
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let version = [2, 3000, 1015901307];
    try {
      const v = await fetchLatestBaileysVersion();
      if (v && v.version) version = v.version;
    } catch (e) {}

    // Arquivo local para persistir mensagens recebidas da instância
    const inboxFile = path.join(SESSIONS_BASE_DIR, `inbox_${instanceName}.json`);
    let savedIncoming = [];
    try {
      if (fs.existsSync(inboxFile)) {
        savedIncoming = JSON.parse(fs.readFileSync(inboxFile, 'utf8'));
        if (!Array.isArray(savedIncoming)) savedIncoming = [];
      }
    } catch (e) {
      savedIncoming = [];
    }

    const saveIncomingToDisk = (list) => {
      try {
        fs.writeFileSync(inboxFile, JSON.stringify(list.slice(-200), null, 2), 'utf8');
      } catch (e) {}
    };

    const instData = {
      name: instanceName,
      sock: null,
      status: 'close',
      qrBase64: null,
      ownerNumber: null,
      incomingMessages: savedIncoming,
      apiSentMsgIds: new Set(),
      sentMsgIdToPhone: {},
      lidToPhone: {},
      lastMessagedPhone: null
    };

    instances[instanceName] = instData;

    const sock = makeWASocket({
      version,
      logger: silentLogger,
      auth: state,
      browser: Browsers ? Browsers.macOS('Desktop') : ['ConsorcioOne', 'Chrome', '1.0.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false
    });

  sock.ev.on('creds.update', saveCreds);

  // Mapeia contatos (JID <-> LID) para resolver números mesmo quando o WhatsApp usa @lid
  const registerContactsMapping = (contactsList) => {
    if (!Array.isArray(contactsList)) return;
    contactsList.forEach(c => {
      const jid = c?.id || '';
      const lid = c?.lid || '';
      if (jid.endsWith('@s.whatsapp.net') && lid) {
        const phone = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (phone) {
          instData.lidToPhone[lid] = phone;
          instData.lidToPhone[lid.split(':')[0] + '@lid'] = phone;
        }
      }
    });
  };

  sock.ev.on('contacts.upsert', registerContactsMapping);
  sock.ev.on('contacts.update', registerContactsMapping);

  // Desempacota mensagens efêmeras / viewOnce / editadas do Baileys
  const unwrapMessageContent = (m) => {
    if (!m) return null;
    if (m.ephemeralMessage?.message) return unwrapMessageContent(m.ephemeralMessage.message);
    if (m.viewOnceMessage?.message) return unwrapMessageContent(m.viewOnceMessage.message);
    if (m.viewOnceMessageV2?.message) return unwrapMessageContent(m.viewOnceMessageV2.message);
    if (m.viewOnceMessageV2Extension?.message) return unwrapMessageContent(m.viewOnceMessageV2Extension.message);
    if (m.documentWithCaptionMessage?.message) return unwrapMessageContent(m.documentWithCaptionMessage.message);
    if (m.editedMessage?.message?.protocolMessage?.editedMessage) {
      return unwrapMessageContent(m.editedMessage.message.protocolMessage.editedMessage);
    }
    return m;
  };

  // Escuta todas as mensagens recebidas pelo WhatsApp em tempo real (apenas novas notificações 'notify')
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' || !Array.isArray(messages)) return;

    for (const msg of messages) {
      try {
        if (!msg || !msg.key || !msg.message) continue;

        const remoteJid = msg.key.remoteJid || '';
        if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.endsWith('@g.us') || remoteJid.endsWith('@newsletter')) {
          continue;
        }

        // Ignora mensagens que foram disparadas pela própria aplicação via API
        const msgId = msg.key.id;
        if (!msgId || instData.apiSentMsgIds.has(msgId)) continue;
        if (msg.key.fromMe) continue;

        const content = unwrapMessageContent(msg.message);
        if (!content) continue;

        const text =
          content.conversation ||
          content.extendedTextMessage?.text ||
          content.imageMessage?.caption ||
          content.videoMessage?.caption ||
          content.documentMessage?.caption ||
          content.buttonsResponseMessage?.selectedDisplayText ||
          content.listResponseMessage?.title ||
          content.templateButtonReplyMessage?.selectedDisplayText ||
          (content.audioMessage ? '🎵 [Áudio recebido no WhatsApp]' : '') ||
          (content.imageMessage ? '📷 [Imagem recebida no WhatsApp]' : '') ||
          (content.videoMessage ? '🎥 [Vídeo recebido no WhatsApp]' : '') ||
          (content.documentMessage ? `📄 [Documento: ${content.documentMessage.fileName || 'Arquivo'}]` : '') ||
          (content.stickerMessage ? '🏷️ [Figurinha recebida]' : '') ||
          (content.contactMessage ? `👤 [Contato: ${content.contactMessage.displayName || ''}]` : '') ||
          (content.locationMessage ? '📍 [Localização recebida]' : '');

        if (!text || !String(text).trim()) continue;

        // Ignora mensagens antigas de histórico sincronizadas na reconexão (mais de 10 minutos atrás)
        const rawTs = Number(msg.messageTimestamp?.low || msg.messageTimestamp || 0);
        const tsMs = rawTs > 0 ? (rawTs < 1e12 ? rawTs * 1000 : rawTs) : Date.now();
        if (type !== 'notify' && Date.now() - tsMs > 10 * 60 * 1000) continue;

        // Resolve o telefone do remetente mesmo quando o WhatsApp entrega @lid (Linked Identity)
        let senderPhone = '';
        const candidates = [
          remoteJid,
          msg.key.remoteJidAlt,
          msg.key.senderPn,
          msg.senderPn,
          msg.key.participant,
          msg.key.participantAlt,
          msg.participant
        ].filter(Boolean);

        for (const cand of candidates) {
          if (String(cand).endsWith('@s.whatsapp.net')) {
            const digits = String(cand).split('@')[0].split(':')[0].replace(/\D/g, '');
            if (digits.length >= 10) {
              senderPhone = digits;
              break;
            }
          }
        }

        // Se o cliente respondeu citando (swipe reply) uma mensagem enviada por nós, recupera o telefone pelo stanzaId
        const quotedId = content.extendedTextMessage?.contextInfo?.stanzaId;
        if (!senderPhone && quotedId && instData.sentMsgIdToPhone[quotedId]) {
          senderPhone = instData.sentMsgIdToPhone[quotedId];
        }

        // Verifica mapa @lid -> telefone
        const normLid = remoteJid.split(':')[0] + '@lid';
        if (!senderPhone && (instData.lidToPhone[remoteJid] || instData.lidToPhone[normLid])) {
          senderPhone = instData.lidToPhone[remoteJid] || instData.lidToPhone[normLid];
        }

        // Se veio como @lid e acabamos de conversar com um número, associa o @lid a esse último telefone
        if (!senderPhone && remoteJid.endsWith('@lid') && instData.lastMessagedPhone) {
          senderPhone = instData.lastMessagedPhone;
        }

        // Fallback final: dígitos do remoteJid
        if (!senderPhone) {
          senderPhone = remoteJid.split('@')[0].split(':')[0].replace(/\D/g, '');
        }

        // Salva vínculo @lid -> telefone para as próximas mensagens
        if (remoteJid.endsWith('@lid') && senderPhone.length >= 10) {
          instData.lidToPhone[remoteJid] = senderPhone;
          instData.lidToPhone[normLid] = senderPhone;
        }

        if (instData.incomingMessages.some(m => m.id === msgId)) continue;

        const dt = new Date(tsMs);
        const hora = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        const pushName = (msg.pushName || msg.verifiedBizName || '').trim();

        const incomingItem = {
          id: msgId,
          phone: senderPhone,
          remoteJid: remoteJid,
          pushName: pushName,
          text: String(text).trim(),
          timestamp: tsMs,
          hora: hora
        };

        instData.incomingMessages.push(incomingItem);
        if (instData.incomingMessages.length > 200) {
          instData.incomingMessages = instData.incomingMessages.slice(-200);
        }
        saveIncomingToDisk(instData.incomingMessages);

        // Se o cliente respondeu, cancela automaticamente a 2ª e 3ª mensagens agendadas para esse número
        cancelPendingSchedulesForPhone(instanceName, senderPhone);

        console.log(`[${instanceName}] 📩 Resposta recebida de +${senderPhone} (${pushName || 'Cliente'}): "${incomingItem.text}"`);
      } catch (err) {
        console.error(`[${instanceName}] Erro ao processar mensagem recebida:`, err);
      }
    }
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      try {
        const qrImg = await qrcode.toDataURL(qr);
        instData.qrBase64 = qrImg;
        instData.status = 'connecting';
        console.log(`[${instanceName}] Novo QR Code gerado para conexão`);
      } catch (err) {
        console.error('Erro ao gerar imagem QR:', err);
      }
    }

    if (connection === 'close') {
      const statusCode = (lastDisconnect?.error)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      instData.status = 'close';
      instData.qrBase64 = null;
      console.log(`[${instanceName}] Conexão fechada. Reconectar:`, shouldReconnect);

      if (shouldReconnect) {
        delete instances[instanceName];
        setTimeout(() => getOrCreateInstance(instanceName), 3000);
      } else {
        console.log(`[${instanceName}] Sessão desconectada pelo usuário. Limpando credenciais para permitir novo QR Code.`);
        delete instances[instanceName];
        try {
          fs.rmSync(authDir, { recursive: true, force: true });
        } catch (err) {
          console.error(`[${instanceName}] Erro ao limpar pasta de sessão:`, err);
        }
      }
    } else if (connection === 'open') {
      instData.status = 'open';
      instData.qrBase64 = null;
      instData.ownerNumber = sock.user?.id ? sock.user.id.split(':')[0] : 'Conectado';
      console.log(`[${instanceName}] ✓ WhatsApp Conectado com sucesso! Número: +${instData.ownerNumber}`);
    }
  });

    instData.sock = sock;
    instances[instanceName] = instData;
    return instData;
  })();

  instanceCreationLocks[instanceName] = createPromise;
  try {
    return await createPromise;
  } finally {
    delete instanceCreationLocks[instanceName];
  }
}

// 1. Estado da Instância (Compatível com Evolution API)
app.get('/instance/connectionState/:instance', async (req, res) => {
  const { instance } = req.params;
  const inst = instances[instance];

  if (!inst) {
    return res.json({
      instance: {
        instanceName: instance,
        state: 'close',
        owner: null
      }
    });
  }

  res.json({
    instance: {
      instanceName: instance,
      state: inst.status,
      owner: inst.ownerNumber
    }
  });
});

// 2. Conectar / Obter QR Code (Compatível com Evolution API)
app.get('/instance/connect/:instance', async (req, res) => {
  const { instance } = req.params;
  try {
    const inst = await getOrCreateInstance(instance);

    if (inst.status === 'open') {
      return res.json({
        instance: {
          instanceName: instance,
          state: 'open',
          owner: inst.ownerNumber
        },
        message: 'Instância já está conectada.'
      });
    }

    let attempts = 0;
    while (!inst.qrBase64 && inst.status !== 'open' && attempts < 25) {
      await new Promise(r => setTimeout(r, 200));
      attempts++;
    }

    if (inst.qrBase64) {
      return res.json({
        base64: inst.qrBase64,
        code: inst.qrBase64
      });
    }

    res.json({
      instance: {
        instanceName: instance,
        state: inst.status,
        owner: inst.ownerNumber
      }
    });
  } catch (err) {
    console.error(`Erro ao conectar instância ${instance}:`, err);
    res.status(500).json({ error: err.message });
  }
});

// 3. Desconectar / Desvincular Aparelho (Compatível com Evolution API)
const handleInstanceLogout = async (req, res) => {
  const { instance } = req.params;
  const authDir = path.join(SESSIONS_BASE_DIR, instance);
  const inst = instances[instance];

  try {
    if (inst && inst.sock) {
      try {
        await inst.sock.logout();
      } catch (e) {}
      try {
        inst.sock.end();
      } catch (e) {}
    }
    delete instances[instance];
    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
    }
    console.log(`[${instance}] ✓ Aparelho desvinculado com sucesso. Pronto para vincular outro celular via QR Code.`);
    res.json({
      status: 'SUCCESS',
      error: false,
      response: { message: `Instância "${instance}" desvinculada com sucesso.` }
    });
  } catch (err) {
    console.error(`[${instance}] Erro ao desvincular instância:`, err);
    res.status(500).json({ error: err.message });
  }
};

app.delete('/instance/logout/:instance', handleInstanceLogout);
app.post('/instance/logout/:instance', handleInstanceLogout);

// Fila por instância para evitar colisão de sessão Signal (Closing session / Timed Out) em envios seguidos
const instanceSendQueues = {};

function enqueueInstanceSend(instanceName, taskFn) {
  const prev = instanceSendQueues[instanceName] || Promise.resolve();
  const next = prev.then(taskFn, taskFn);
  instanceSendQueues[instanceName] = next.catch(() => {});
  return next;
}

// Corrige eventuais caracteres corrompidos () e normaliza texto para UTF-8 NFC antes do envio
function sanitizeTextUtf8(str) {
  if (!str) return '';
  let s = String(str);
  if (s.includes('\uFFFD')) {
    const fixes = [
      [/\bOl\uFFFD/gi, 'Olá'],
      [/\bvoc\uFFFD/gi, 'você'],
      [/\bcons\uFFFDrcio/gi, 'consórcio'],
      [/\bim\uFFFDvel/gi, 'imóvel'],
      [/\bcr\uFFFDdito/gi, 'crédito'],
      [/\bsimula\uFFFD\uFFFDo/gi, 'simulação'],
      [/\bop\uFFFD\uFFFDes/gi, 'opções'],
      [/\btamb\uFFFDm/gi, 'também'],
      [/\bn\uFFFDo\b/gi, 'não'],
      [/\best\uFFFD\b/gi, 'está'],
      [/\bat\uFFFD\b/gi, 'até'],
      [/\bd\uFFFDvida/gi, 'dúvida']
    ];
    fixes.forEach(([regex, rep]) => { s = s.replace(regex, rep); });
    s = s.replace(/\uFFFD/g, '');
  }
  return s.normalize('NFC');
}

// Resolve o JID real do WhatsApp (testa variante brasileira com e sem o 9º dígito para evitar bad-request)
async function resolveTargetJid(inst, rawDigits) {
  const candidates = [rawDigits];
  if (rawDigits.startsWith('55') && rawDigits.length === 13 && rawDigits[4] === '9') {
    candidates.push(rawDigits.slice(0, 4) + rawDigits.slice(5)); // Sem o 9º dígito
  } else if (rawDigits.startsWith('55') && rawDigits.length === 12) {
    candidates.push(rawDigits.slice(0, 4) + '9' + rawDigits.slice(4)); // Com o 9º dígito
  }

  for (const cand of candidates) {
    try {
      const waResults = await Promise.race([
        inst.sock.onWhatsApp(cand),
        new Promise((_, reject) => setTimeout(() => reject(new Error('onWhatsApp timeout')), 4000))
      ]);
      if (Array.isArray(waResults) && waResults[0]) {
        if (waResults[0].exists === true && waResults[0].jid) {
          if (waResults[0].lid) {
            inst.lidToPhone[waResults[0].lid] = rawDigits;
            inst.lidToPhone[String(waResults[0].lid).split(':')[0] + '@lid'] = rawDigits;
          }
          return waResults[0].jid;
        }
      }
    } catch (e) {
      // Se onWhatsApp falhar ou der timeout, tenta próximo ou fallback
    }
  }

  // Se onWhatsApp respondeu explicitamente que nenhuma variante existe, ainda tenta o padrão apenas se não houve resposta definitiva,
  // mas se confirmou que não existe, lança erro 404 claro
  try {
    const finalCheck = await Promise.race([
      inst.sock.onWhatsApp(...candidates),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))
    ]);
    if (Array.isArray(finalCheck) && finalCheck.length > 0 && finalCheck.every(r => r.exists === false)) {
      const notFoundErr = new Error(`O número +${rawDigits} não possui WhatsApp ativo.`);
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }
  } catch (e) {
    if (e.statusCode === 404) throw e;
  }

  return `${rawDigits}@s.whatsapp.net`;
}

// Simula presença humana ("Digitando...") antes de enviar mensagem para reduzir risco de bloqueio anti-spam da Meta
async function sendWithHumanPresence(inst, targetJid, text, digits) {
  const cleanText = sanitizeTextUtf8(text);
  try {
    await inst.sock.sendPresenceUpdate('composing', targetJid);
    const typingMs = 2200 + Math.floor(Math.random() * 2000);
    await new Promise(r => setTimeout(r, typingMs));
    await inst.sock.sendPresenceUpdate('paused', targetJid);
  } catch (e) {
    // Nunca impede o envio se a atualização de presença falhar
  }

  let sent;
  try {
    sent = await inst.sock.sendMessage(targetJid, { text: cleanText });
  } catch (err) {
    const fallbackJid = `${digits}@s.whatsapp.net`;
    if (String(err?.message || '').toLowerCase().includes('bad-request') && targetJid !== fallbackJid) {
      sent = await inst.sock.sendMessage(fallbackJid, { text: cleanText });
    } else {
      throw err;
    }
  }
  if (sent?.key?.id) {
    inst.apiSentMsgIds.add(sent.key.id);
    inst.sentMsgIdToPhone[sent.key.id] = digits;
  }
  inst.lastMessagedPhone = digits;
  return sent;
}

// 4. Enviar Mensagem de Texto (Compatível com Evolution API)
app.post('/message/sendText/:instance', async (req, res) => {
  const { instance } = req.params;
  const { number, text } = req.body;

  if (!number || !text) {
    return res.status(400).json({ error: 'Parâmetros "number" e "text" são obrigatórios.' });
  }

  const inst = instances[instance];
  if (!inst || inst.status !== 'open' || !inst.sock) {
    return res.status(503).json({
      error: `Instância "${instance}" não está conectada ao WhatsApp. Abra o menu Conexão WhatsApp e escaneie o QR Code.`
    });
  }

  let digits = String(number).replace(/\D/g, '');
  if (digits.startsWith('550') && digits.length >= 13) {
    digits = '55' + digits.slice(3);
  } else if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) {
    digits = digits.slice(1);
  }
  if (!digits.startsWith('55') && (digits.length === 10 || digits.length === 11)) {
    digits = '55' + digits;
  }

  // Valida se o telefone possui DDI + DDD + número (mínimo 12 dígitos com 55, ex: 552199999999)
  if (digits.length < 12) {
    console.warn(`[${instance}] Número de telefone incompleto rejeitado: "${number}" -> "${digits}"`);
    return res.status(400).json({
      error: `Número de WhatsApp incompleto ("${number}"). Verifique se o contato possui DDD + número completo (ex: +55 21 99999-9999).`
    });
  }

  try {
    const result = await enqueueInstanceSend(instance, async () => {
      const targetJid = await resolveTargetJid(inst, digits);
      const sent = await sendWithHumanPresence(inst, targetJid, text, digits);
      console.log(`[${instance}] ✓ Mensagem enviada para ${targetJid}`);
      return sent;
    });

    res.json({
      status: 'SUCCESS',
      key: result.key,
      message: result.message
    });
  } catch (err) {
    console.error(`[${instance}] Erro ao enviar mensagem para ${number}:`, err);
    const statusCode = err.statusCode || err?.output?.statusCode || 500;
    const msg = String(err.message || '').toLowerCase() === 'bad-request'
      ? `WhatsApp recusou o envio (bad-request) para +${digits}. Verifique se o número +${digits} existe no WhatsApp ou se a conta conectada (+${inst.ownerNumber || ''}) está com restrição temporária da Meta.`
      : err.message;
    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({ error: msg });
  }
});

// 5. Listar Mensagens Recebidas da Instância (Polling em Tempo Real para Caixa de Entrada)
app.get('/message/inbox/:instance', async (req, res) => {
  const { instance } = req.params;
  let inst = instances[instance];

  // Se a sessão já existir em disco mas ainda não tiver sido instanciada em memória, inicializa
  if (!inst) {
    const authDir = path.join(SESSIONS_BASE_DIR, instance);
    if (fs.existsSync(authDir)) {
      try {
        inst = await getOrCreateInstance(instance);
      } catch (e) {}
    }
  }

  const messages = inst ? (inst.incomingMessages || []) : [];
  res.json({
    status: 'SUCCESS',
    instance: instance,
    connected: Boolean(inst && inst.status === 'open'),
    messages: messages
  });
});

// 6. Excluir / Limpar Mensagens Recebidas da Instância (evita que mensagens excluídas na UI voltem no polling)
const handleDeleteInboxMessages = (req, res) => {
  const { instance } = req.params;
  const { messageIds, phone, pushName, clearAll } = req.body || {};
  const inst = instances[instance];
  const inboxFile = path.join(SESSIONS_BASE_DIR, `inbox_${instance}.json`);

  const filterList = (list) => {
    if (!Array.isArray(list)) return [];
    if (clearAll) return [];
    const idsSet = new Set(Array.isArray(messageIds) ? messageIds : []);
    const cleanTargetPhone = String(phone || '').replace(/\D/g, '').slice(-8);
    const cleanTargetName = String(pushName || '').trim().toLowerCase();

    return list.filter(m => {
      if (m.id && idsSet.has(m.id)) return false;
      if (cleanTargetPhone && cleanTargetPhone.length >= 8) {
        const mPhone = String(m.phone || '').replace(/\D/g, '').slice(-8);
        if (mPhone && mPhone === cleanTargetPhone) return false;
      }
      if (cleanTargetName && m.pushName && String(m.pushName).trim().toLowerCase() === cleanTargetName) {
        return false;
      }
      return true;
    });
  };

  if (inst && Array.isArray(inst.incomingMessages)) {
    inst.incomingMessages = filterList(inst.incomingMessages);
    try {
      fs.writeFileSync(inboxFile, JSON.stringify(inst.incomingMessages, null, 2), 'utf8');
    } catch (e) {}
  } else if (fs.existsSync(inboxFile)) {
    try {
      const current = JSON.parse(fs.readFileSync(inboxFile, 'utf8'));
      const updated = filterList(current);
      fs.writeFileSync(inboxFile, JSON.stringify(updated, null, 2), 'utf8');
    } catch (e) {}
  }

  res.json({ status: 'SUCCESS' });
};

app.delete('/message/inbox/:instance', handleDeleteInboxMessages);
app.post('/message/inbox/delete/:instance', handleDeleteInboxMessages);

// =========================================================================
// 7. AGENDADOR REAL DE FOLLOW-UP DE CAMPANHAS (2ª MENSAGEM 24H / 3ª MENSAGEM 48H)
// Roda 24h no servidor (Railway) mesmo com o navegador fechado e cancela se o cliente responder
// =========================================================================
const getBrPhoneCoreServer = (rawPhone) => {
  let d = String(rawPhone || '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length >= 10) return d.slice(0, 2) + d.slice(-8);
  return d;
};

const getSchedulesFilePath = (instanceName) => path.join(SESSIONS_BASE_DIR, `schedules_${instanceName}.json`);

const loadSchedulesForInstance = (instanceName) => {
  try {
    const file = getSchedulesFilePath(instanceName);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (e) {}
  return [];
};

const saveSchedulesForInstance = (instanceName, list) => {
  try {
    if (!fs.existsSync(SESSIONS_BASE_DIR)) {
      fs.mkdirSync(SESSIONS_BASE_DIR, { recursive: true });
    }
    const file = getSchedulesFilePath(instanceName);
    fs.writeFileSync(file, JSON.stringify((list || []).slice(-1000), null, 2), 'utf8');
  } catch (e) {
    console.error(`[${instanceName}] Erro ao salvar agendamentos:`, e.message);
  }
};

function cancelPendingSchedulesForPhone(instanceName, rawPhone) {
  const targetCore = getBrPhoneCoreServer(rawPhone);
  if (!targetCore || targetCore.length < 8) return;
  const list = loadSchedulesForInstance(instanceName);
  let changed = false;
  list.forEach(job => {
    if (job.status === 'pending' && getBrPhoneCoreServer(job.phone) === targetCore) {
      job.status = 'cancelled_replied';
      job.cancelledAt = Date.now();
      changed = true;
    }
  });
  if (changed) {
    saveSchedulesForInstance(instanceName, list);
    console.log(`[${instanceName}] 🛑 Follow-ups pendentes cancelados para +${rawPhone} (cliente respondeu).`);
  }
}

// Verifica se o horário atual em Brasília (America/Sao_Paulo) está dentro do intervalo [windowStart, windowEnd]
function getBrazilMinutesNow() {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const [hStr, mStr] = fmt.format(new Date()).split(':');
  return (parseInt(hStr, 10) * 60) + parseInt(mStr, 10);
}

function parseHmToMinutes(hm, fallbackMin) {
  if (!hm || typeof hm !== 'string' || !hm.includes(':')) return fallbackMin;
  const [h, m] = hm.split(':').map(n => parseInt(n, 10));
  if (isNaN(h) || isNaN(m)) return fallbackMin;
  return (h * 60) + m;
}

function isWithinBrazilWindow(windowStart, windowEnd) {
  if (!windowStart || !windowEnd) return true;
  const nowMin = getBrazilMinutesNow();
  const startMin = parseHmToMinutes(windowStart, 9 * 60);
  const endMin = parseHmToMinutes(windowEnd, 18 * 60);
  if (endMin <= startMin) return true;
  return nowMin >= startMin && nowMin < endMin;
}

function getNextBrazilWindowMs(windowStart, windowEnd, staggerIdx = 0) {
  const nowMin = getBrazilMinutesNow();
  const startMin = parseHmToMinutes(windowStart, 9 * 60);
  const endMin = parseHmToMinutes(windowEnd, 18 * 60);
  let waitMinutes = 0;
  if (nowMin < startMin) {
    waitMinutes = startMin - nowMin;
  } else if (nowMin >= endMin) {
    waitMinutes = (24 * 60 - nowMin) + startMin;
  }
  return Date.now() + (waitMinutes * 60 * 1000) + (staggerIdx * 25000);
}

// Agendar ou atualizar follow-ups (2ª e 3ª mensagens) de uma campanha
app.post('/campaign/schedule/:instance', (req, res) => {
  const { instance } = req.params;
  const { campaignId, campaignName, items, windowStart, windowEnd } = req.body || {};

  if (!campaignId || !Array.isArray(items)) {
    return res.status(400).json({ error: 'Parâmetros "campaignId" e "items" são obrigatórios.' });
  }

  let list = loadSchedulesForInstance(instance);

  // Remove agendamentos ainda pendentes desta campanha para substituir pelos novos textos/horários (suporta edição)
  list = list.filter(j => !(j.campaignId === campaignId && j.status === 'pending'));

  const now = Date.now();
  let added = 0;

  items.forEach((item, idx) => {
    const cleanText = String(item.text || '').trim();
    let digits = String(item.phone || '').replace(/\D/g, '');
    if (!digits.startsWith('55') && (digits.length === 10 || digits.length === 11)) {
      digits = '55' + digits;
    }
    if (!cleanText || digits.length < 12) return;

    const sendAtMs = Number(item.sendAt) || (now + 24 * 60 * 60 * 1000);
    // Evita reagendar uma etapa que já foi enviada ou cancelada por resposta para este prospect
    const alreadyDone = list.some(
      j =>
        j.campaignId === campaignId &&
        j.step === item.step &&
        getBrPhoneCoreServer(j.phone) === getBrPhoneCoreServer(digits) &&
        (j.status === 'sent' || j.status === 'cancelled_replied')
    );
    if (alreadyDone) return;

    list.push({
      id: `sch-${campaignId}-${item.step}-${digits}-${now}-${idx}`,
      campaignId,
      campaignName: campaignName || 'Campanha WhatsApp',
      prospectId: item.prospectId || '',
      nome: item.nome || 'Cliente',
      phone: digits,
      formattedPhone: item.formattedPhone || item.phone,
      step: item.step || '2ª Mensagem',
      text: cleanText,
      sendAt: sendAtMs,
      windowStart: item.windowStart || windowStart || '09:00',
      windowEnd: item.windowEnd || windowEnd || '18:00',
      paused: Boolean(item.paused),
      status: 'pending',
      createdAt: now
    });
    added++;
  });

  saveSchedulesForInstance(instance, list);
  console.log(`[${instance}] ⏰ ${added} agendamento(s) de follow-up salvos para campanha "${campaignName || campaignId}".`);

  res.json({
    status: 'SUCCESS',
    scheduled: added,
    totalJobs: list.length
  });
});

// Pausar ou retomar agendamentos de uma campanha
app.post('/campaign/schedule/pause/:instance', (req, res) => {
  const { instance } = req.params;
  const { campaignId, paused } = req.body || {};
  if (!campaignId) return res.status(400).json({ error: 'Parâmetro "campaignId" é obrigatório.' });

  const list = loadSchedulesForInstance(instance);
  let updated = 0;
  list.forEach(j => {
    if (j.campaignId === campaignId && j.status === 'pending') {
      j.paused = Boolean(paused);
      updated++;
    }
  });
  saveSchedulesForInstance(instance, list);
  res.json({ status: 'SUCCESS', updated, paused: Boolean(paused) });
});

// Excluir todos os agendamentos de uma campanha excluída
app.post('/campaign/schedule/delete/:instance', (req, res) => {
  const { instance } = req.params;
  const { campaignId } = req.body || {};
  if (!campaignId) return res.status(400).json({ error: 'Parâmetro "campaignId" é obrigatório.' });

  const list = loadSchedulesForInstance(instance);
  const filtered = list.filter(j => j.campaignId !== campaignId);
  saveSchedulesForInstance(instance, filtered);
  res.json({ status: 'SUCCESS', removed: list.length - filtered.length });
});

// Listar agendamentos (para sincronização da UI com mensagens já disparadas pelo Railway)
app.get('/campaign/schedule/:instance', (req, res) => {
  const { instance } = req.params;
  const list = loadSchedulesForInstance(instance);
  res.json({
    status: 'SUCCESS',
    instance,
    schedules: list
  });
});

// Worker contínuo (a cada 15 segundos) que dispara os follow-ups cujo horário chegou
let isProcessingSchedules = false;
setInterval(async () => {
  if (isProcessingSchedules) return;
  isProcessingSchedules = true;

  try {
    if (!fs.existsSync(SESSIONS_BASE_DIR)) return;
    const files = fs.readdirSync(SESSIONS_BASE_DIR).filter(f => f.startsWith('schedules_') && f.endsWith('.json'));

    for (const file of files) {
      const instanceName = file.replace(/^schedules_/, '').replace(/\.json$/, '');
      const list = loadSchedulesForInstance(instanceName);
      const now = Date.now();
      const dueJobs = list.filter(j => j.status === 'pending' && !j.paused && Number(j.sendAt) <= now);
      if (dueJobs.length === 0) continue;

      let inst = instances[instanceName];
      if (!inst) {
        const authDir = path.join(SESSIONS_BASE_DIR, instanceName);
        if (fs.existsSync(authDir)) {
          try {
            inst = await getOrCreateInstance(instanceName);
          } catch (e) {}
        }
      }
      if (!inst || inst.status !== 'open' || !inst.sock) continue;

      let changed = false;
      let deferredIdx = 0;
      for (const job of dueJobs) {
        // Respeita estritamente o horário comercial configurado (fuso de Brasília)
        if (job.windowStart && job.windowEnd && !isWithinBrazilWindow(job.windowStart, job.windowEnd)) {
          job.sendAt = getNextBrazilWindowMs(job.windowStart, job.windowEnd, deferredIdx++);
          changed = true;
          continue;
        }
        try {
          const sent = await enqueueInstanceSend(instanceName, async () => {
            const targetJid = await resolveTargetJid(inst, job.phone);
            const resMsg = await sendWithHumanPresence(inst, targetJid, job.text, job.phone);
            return resMsg;
          });

          const dt = new Date();
          job.status = 'sent';
          job.sentAt = Date.now();
          job.sentHora = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
          job.waMsgId = sent?.key?.id || `sch-sent-${Date.now()}`;
          changed = true;
          console.log(`[${instanceName}] ⏰✓ Follow-up (${job.step}) enviado para +${job.phone} (${job.nome}).`);
        } catch (err) {
          job.retries = (job.retries || 0) + 1;
          if (job.retries >= 3) {
            job.status = 'error';
            job.error = err.message;
          } else {
            // Reagenda para tentar novamente em 2 minutos
            job.sendAt = Date.now() + 2 * 60 * 1000;
          }
          changed = true;
          console.error(`[${instanceName}] Erro ao enviar follow-up (${job.step}) para +${job.phone}:`, err.message);
        }
      }

      if (changed) {
        saveSchedulesForInstance(instanceName, list);
      }
    }
  } catch (e) {
    console.error('[Scheduler] Erro no loop de agendamentos:', e.message);
  } finally {
    isProcessingSchedules = false;
  }
}, 15000);
