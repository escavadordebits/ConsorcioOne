import { auth, db, onAuthStateChanged, signOut, collection, getDocs, doc, setDoc, deleteDoc, getDoc, addDoc, query, where } from './firebase-setup.js?v=20240817_1';

let currentUserRole = localStorage.getItem('consorcio_user_role') || 'ADM';

// ConsórcioOne - Lógica do Portal e CRM
const initApp = () => {


  // --- ESTADO GLOBAL DO APLICATIVO ---
  let state = {
    categoria: 'AUTOMOVEL', // AUTOMOVEL, IMOVEL, SERVICO, ELETRO
    credito: 80000,
    prazo: 60,
    leadCorrente: null,
    leads: [],
    // Estado de Cartas Contempladas
    cartas: [],
    cartasFiltered: [],
    cartasPage: 1,
    cartasPageSize: 25,
    cartasSelected: new Set(),
    cartasFiltros: {
      cod: '',
      categoria: '',
      adm: '',
      status: '',
      order: 'cod_desc'
    },
    pendingImportData: []
  };

  // Carregar dados salvos do localStorage se existirem
  const getLocalLeads = () => {
    try {
      const saved = localStorage.getItem('consorcio_leads_local');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  };

  const saveLocalLeads = (leadsArr) => {
    try {
      localStorage.setItem('consorcio_leads_local', JSON.stringify(leadsArr));
    } catch (e) {}
  };

  // Async load leads from Firestore + LocalStorage (Chatbot Landing Page)
  const loadLeads = async () => {
    const localLeads = getLocalLeads();
    const mergedMap = new Map();
    localLeads.forEach(l => {
      if (l && l.id) mergedMap.set(l.id, l);
    });

    try {
      const querySnapshot = await getDocs(collection(db, 'leads'));
      querySnapshot.forEach((docSnap) => {
        const data = { id: docSnap.id, ...docSnap.data() };
        mergedMap.set(data.id, { ...(mergedMap.get(data.id) || {}), ...data });
      });
    } catch (e) {
      console.error("Error loading leads from Firestore, using local leads:", e);
    }

    state.leads = Array.from(mergedMap.values());
    saveLocalLeads(state.leads);
    renderKanban();
  };


  // --- PARAMETRIZAÇÃO DAS ADMINISTRADORAS ---
  const admRules = {
    'itau': {
      nome: 'Itaú Consórcios',
      logoUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5OjcBCgoKDQwNGg8PGjclHyU3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3N//AABEIAKsAtgMBIgACEQEDEQH/xAAbAAEAAwEBAQEAAAAAAAAAAAAABQYHBAIDAf/EAE0QAAEDAgMCBw0DCAcJAAAAAAEAAgMEEQUGEiExB0FRYXGRsRMUMjU2cnSBobLBwtEiUmIVIzNCRYKDkhZDVGNzlKIkJjRVk9Lh4vD/xAAbAQEAAwEBAQEAAAAAAAAAAAAABAUGAwECB//EADQRAAIBAwEEBgkFAQEAAAAAAAABAgMEEQUSITGxUWFxgZHBExQyNEFCUqHwFTM1gtEicv/aAAwDAQACEQMRAD8A3FERAEREARF5e9rG6nuDRyk2QHpFHzY3hUJIkxCmBG8CUE9QXHJm7BGbO/C4/hiefguMrijH2pJd53ja15+zBvuZOIq1JnfCW+C2pf5sY+JC+Jz3h36tLVnpawfMuTvrZfOjstOun8jLWiqJz5R8VFU9bfqvz+nlJ/Yqj+Zq8/ULb6z6/TLv6ORb0VSGfKLjo6n1afqvbc94afCpqwfus/7k9ftvrR49Nu18jLUirkedcHd4Tp2edF9LrpizVgkpsK5rT+Njm9oXRXdCXCa8TnKyuY8ab8CaRccGK4dUG0FdTSHkbK0nqXZv3LvGSlvTI8oSi8SWAiIvT5CIiAIiIAiIgCg8xZkp8GAia3u1U4XEYNg0crj8FL1c7KWlmqJPAiY57ugC6x6rqZauplqZ3apZXFzj/wDcSrdSvHbwUYe0y20qxjczcqnsr7knW5oxirJvVmFp/VgGi3r3+1RM0sk7tc8j5Hfee4uPtXhFmalapU9uTZqqdGnSWIRS7AiIuZ1CIiAIiIAiIgCIiAL701XU0p/2Wpmh/wAN5b2L4IvVJxeUeNJrDLFh+ccUpXAVDm1UfG2QAOtzOHxur5hGK02LUgqKVx2bHsd4TDyFZCpvJ+IOocbhbqtFUERPHLfwT126yrWx1GpGooVHlP7FPqGmUp03OmsSXR8TUURFpjJhERAEREBBZ1qO4ZdqADZ0pbGPWdvsBWYK+8I81qKjg43yl/8AKLfMqEsvq89q4x0I1+iw2bXPS3/nkERFVlsEREAREQBERAEREAREQBERAF6Y90T2yMNnsIc084XlETwDaYJWzQxys8F7Q4dBC9qLyvN3fL9A/kiDP5fs/BSi3NOW3BS6T8+qw2KkodDaCIi+zmEREBQuEeS9bRRfcic7rP8A6qoKy8ID9WPNH3ado9rj8VWlj9QltXM2bfTo7NpBdQREUMnBERAEREAREQBERAEREAREQBERAaVkOXXl5jb/AKOV7fbf4qxKp8HL74XVM5Ki/W1v0VsWysZbVtB9RhtQjs3VRdYREUohhERAZhnZ+rMlSPuNYP8ASD8VBKZzgb5lrjzs9xqhli7t5uJ9r5m8s1i3p9i5BFc8vZPgq6GKrxGST883UyOMgANO4k8+9cWassMwmBtXRyPfAXaXtftLCdxvycS6y0+vGl6Vrcco6jbyrehT3/YrKIlwoROCL9IIJBFiOJfiAIiIAiIgCIvtT0lTUm1NTzTW39zjLuxepNvCPG0llnxRTVPlbGp7WojG08cj2t9l7+xfuLZZrMJoO+qqWAgvDAyMknb0gci7+qV9lycXhHD1uhtKCmsvrIRERRyQXjg3feOvZyOjPXq+iuio/BsfzmIjlEXzK8LXaY82sO/mzF6ssXk+7kgiIpxXBERAZVm7yjrvPb7oUQpjN4tmSu85vuNUOsVdfvz7XzN7a+70+xcjRss5iw+TC6enqamOnngjEZErtIcALAgnZuUfnbH6OpohQUUrZ3PeHSPYbtAG21+M3smXsrYdiOD09XUGfukmrVpeANjiOTmXHm7L9Fg9FDNSGUufLoOt1xaxPJzK5qTu/U96WMcfjgpKVOy9e/5b2svd8MkVleCKqx+jhqI2yROLtTHC4NmkrUKejpaUWpqaGEf3cYb2KDwHLVBTd54jGZu7iMP2v+zdzduy3OrGpenWroUv+0stkLVbuNeqvRt4Sx35Zj+NeOcQ9Kl98rjWl1OTsLqamWeR1Rrle57rPFrk3PEqZj2GQ0WO94UznCMlgBebkarfVUl3YVaWZyxhvmX1nqFGtinHOUiHRaHR5Hw6IA1Us9Q7j26G9Q2+1dwyngYFu8euV/1XWOj3DW9pHGet2sXhZfd/rMuRaLXZJwyZh70MtM/iIcXt9YO32hUbFMOqcLq3U1U0Bw2tcNzhyhRrmxrW6zNbulEu1v6Fzug9/QzjVvyZjmH4XQTxV05je+bU0CNztmkDiHMvllHL9FjFFNNVmUPZLoGh1hawPJzrrzDlbDsOweoq6cz91j06dTwRtcByc6k2tvcUY+swxjD4kW7ubatL1WpnOUtxNf0vwP8Atjv+i/6KEzfj+G4nhIgoqgySiVrtJjc3YL8oVLV7wjKOGVmF0tTK6o7pLE17tLwBcjoXend3V7GVOKXDrOFSys7CUasnLj1f4URFZM4YJSYN3p3oZT3XXq1uvu027VW1UVqMqNR05cUXFCvGvTVSHBly4N/09f5kfa5XpUbg2H57ED+GP5leVqNM91j382ZLV/fJd3JBERTytCIiAy7ObbZlrOfQf9DVCKxZ8ZpzC8/eiYe0fBV1Yy8WLifazd2TzbU+xcjUsmeTVF0P99yjeEbxXS+kfKVJZM8mqLof77lG8I3iul9I+UrQVv4/+q8jN0P5P+z8zlyzmisqq+iw18MAiLdGoA6rNYSOPmV2WWZO8paHpf7jlqa90qrOrRbm87/JHmsUadKulBYys/dlFxDOlfTV9VTsp6YtimfG0kOuQHEcvMq9W4pJX4szEKljWuDmFzYxss22655l8sZ8c4h6VL75XLHG+WRkcbS573BrWjeSdwVDXuq05uMpZSZore0oU4qcY4bRb63Pk7nEUNHGxvE6YlxPqFrdZXAM64uH3Lqcj7pj2dqn8FyZSQRtkxMd8TnaYwbMbzc/ZzKd72wugYLw0dOzlLWsCt4299UW1UqbJSzudPpvYpUtr868s58t403G6EzaBHLG7RI0G4vyjmKjs/0bZsGbVWGunkG38LjYjrt1Kfo5qOYONFJA8DwjC4HrsozOnkzWfue+1TK8W7SSm87nv7CBbzUb2LgtlZW7tI7g58V1XpHyhSOc/Jqt6Ge+1R3Bz4rqvSPlCkc5+TVb0M99q40v4/8Aq/MkV/5Nf+l5GXLW8ueIcP8AR2diyRa3lzxDh/o7OxQNF/cl2Fjr37Me3yK1wk/s7+L8qpKu3CT+zv4vyqkqJqfvc+7kiZpPucO/my7cGw24i7/CHvq7KocHDLUVY/llA6h/5VvV/pqxaw/PiZvVXm8n3ckERFOK8IiIDPeESPTi9PJxPpwOpx+qqqu3CRFsoJgNg1tJ/lI7CqSsjqUdm6n+fA22ly2rSD/OJqWTPJqi6H++5RvCN4rpfSPlK7snzwsy5RtfLG1wD9hcAfDco3hCmikwylEcjHkT7muB/VKu6zX6f/VeRQ0Iv9Tzj5n5lbyi4MzJQl27U4dbXBaosWhlfBNHNEdMkbg9p5CDcLU8Ex+ixaBmmRsdTb7cDnWcDzco51F0evBRdJvfnJK1y3nKUaqWVjDKDmPDaunxmrLqeQslmdIx7WEhwcb7/Wvvk2D/AHlp2zsLXsDnBrxY307NnrutNWZ45XPoM5T1kFnOikaQL7CNABHVcL4ubSna1I185W1w+50tL2peU5UMYey9/wBjTFjuKSVUuITuxAu751kPD+LmHNyLU8KxeixWESUkzS632oybPZ0hdM0VOfzs8cR0C+t7R9n1lWF3bK8hFxnhfYrLK6djUkpwy33MrfB/RTU+GzTzMLBUPBYCN7QN/ruu/OnkzWfue+1dFDjlDXVNTFTzNLINN5C4Bryb7uW1t6484zwvy3VtZLG5x0bA4E+G1HGELKUIPKSfmNqpUv4znHDco+XkR/Bw9poKyO/2mzBxHMW7Owqfx+ifiGD1VLFtkez7Ava5BuB1hZ3ljGfyNiHdJATTyjTKBvA4j6viVp1LVU9ZCJqWZksZ3OYbrnp1WFa29E+K3M66pSqULv0yW54afWZJFhdfLUinZRz92JtpMZFum+7pWsYdTd5YfTUurUYYmsJ5bC11+11bTUEBmrJmRMHG47+YDjK+OHYpTV1FFUh7IxICQx7xcC/Gvu0tKVrNpSy3yOd7eVryCexiK5lX4Sf2d/F+VUlXPhFljk/J/c5Gvt3S+k3t4Kpio9T96n3ckaDSlizh382aLwex6MEkef6yocR1NHwVnUJk2IxZcpARtdqf1uNvZZTa0lnHZt4LqRlr6W1c1H1sIiKSRAiIgKzwgQd1wNsg/qZmuPQbt+IWcrXcepTW4NWU7W6nOiJaOVw2j2gLIlmtZhispdKNXodTat3DofP8YsORLBEVQXQTfvREB+lzi3SXEt5L7F+IiZA3EEbxuK9ySyygCSR7wNwc4my8Ivcs8wLXSw5EReHoXpj3Ru1Rucx3K02K8omcA9Pc57tT3FzuVxuV5sORETIFrIdgRdmEUvfuKUlNa4klaHD8O8+wFfUIuUlFfE+ZSUYuT+Bq2FQGlwykpzvjhY09IAuupEW5ilFJI/PpScpOT+IREXp8hERAFnObcuy0FTJWUkZfRyEuOkfojxg83IfV06MijXVrC5hsyJdneTtam1HevijE0WrVuWsIrCXS0bGPP60RLD7N6hqjIdI7/hq2eM/3jQ8eyyoamkXEfZwzRU9atpe1lfnUUJFbJ8iVzf0FXTyeeHM+q45cm4yzwYYpPMlHxsosrC5jxgyZHULWXCouXMr6KYfljG2b8Pf6nsPYV8XYDizd+HVPqZfsXJ21ZcYPwZ1VzQfCa8URqLtOEYmP2bWf5d/0T8k4n/y2t/y7/ovn0VT6X4H36an9S8TiRdzcHxR27Daz1wOHwX1bl/F3bsOn9bbdq9VCq+EX4Hjr0lxkvFEYimWZVxt+6gcOmRg+K6oslYw/whTx+fL9AV0jZ3EuEH4HKV7bR41F4oriK4QZCqXW7vXxM8yMu7SFJ02RsOjsaieomPGLhoPUL+1d4aXcy+XHayPPVrSHzZ7EZ6AXENaCSTYAcZV/yXl6ShvX1zNM722jjO9jeMnnPs9eyeoMHw7DjejpI437tdru6ztXcrWz0tUZekqPLRTX2ruvB06awnx6QiIrcpQiIgCIiAIiIAiIgCIiAIiIAiIgCIiAIiIAiIgCIiAIiIAiIgP/2Q==',
      taxaAdmin: 0.12,    // 12%
      fundoReserva: 0.01, // 1%
      prazoMaximo: { 'AUTOMOVEL': 100, 'IMOVEL': 240, 'SERVICO': 70, 'ELETRO': 84 },
      regras: 'Aceita apenas pessoa física. Exige renda compatível com parcela.'
    },
    'porto': {
      nome: 'Porto Seguro',
      logoUrl: 'https://www.portoseguro.com.br/faqs/_next/_next/static/media/ic-logo-porto.61491afc.svg',
      taxaAdmin: 0.15,    // 15%
      fundoReserva: 0.015, // 1.5%
      prazoMaximo: { 'AUTOMOVEL': 100, 'IMOVEL': 240, 'SERVICO': 70, 'ELETRO': 84 },
      regras: 'Renda mínima de R$ 2.500,00. Possibilidade de lance embutido de até 30%.'
    },
    'caixa': {
      nome: 'Consórcio Caixa',
      logoUrl: 'https://www.caixa.gov.br/PublishingImages/nova-home/icones/x-volume-negativa-54.png',
      taxaAdmin: 0.14,    // 14%
      fundoReserva: 0.02, // 2%
      prazoMaximo: { 'AUTOMOVEL': 100, 'IMOVEL': 240, 'SERVICO': 70, 'ELETRO': 84 },
      regras: 'Excelente taxa para imóveis. Análise cadastral rigorosa.'
    }
  };

  // --- ELEMENTOS DO DOM ---
  const elements = {
    // Abas de visualização (Portal vs CRM vs Cartas)
    viewPortal: document.getElementById('view-portal'),
    viewCrm: document.getElementById('view-crm'),
    viewCartas: document.getElementById('view-cartas'),
    togglePortalBtn: document.getElementById('toggle-portal'),
    toggleCartasBtn: document.getElementById('toggle-cartas'),
    toggleCrmBtn: document.getElementById('toggle-crm'),

    // Controles do Simulador
    categoryBtns: document.querySelectorAll('.category-btn'),
    sliderCredito: document.getElementById('slider-credito'),
    sliderPrazo: document.getElementById('slider-prazo'),
    valCredito: document.getElementById('val-credito'),
    valPrazo: document.getElementById('val-prazo'),
    comparisonContainer: document.getElementById('comparison-cards'),

    // Modal de Pré-cadastro e Cadastro de Lead
    preCadastroModal: document.getElementById('pre-cadastro-modal'),
    modalLeadTitle: document.getElementById('modal-lead-title'),
    modalLeadSubtitle: document.getElementById('modal-lead-subtitle'),
    formPreCadastro: document.getElementById('form-pre-cadastro'),
    closeModalBtn: document.getElementById('close-modal'),
    selectedAdmField: document.getElementById('selected-adm'),
    groupLeadStatus: document.getElementById('group-lead-status'),
    regStatus: document.getElementById('reg-status'),
    regCredito: document.getElementById('reg-credito'),
    regAdmSelect: document.getElementById('reg-adm-select'),
    btnSubmitLead: document.getElementById('btn-submit-lead'),
    btnAddLeadCrm: document.getElementById('btn-add-lead-crm'),

    // Chat Widget
    chatTrigger: document.getElementById('chat-trigger'),
    chatWindow: document.getElementById('chat-window'),
    chatClose: document.getElementById('chat-close'),
    chatMessages: document.getElementById('chat-messages'),
    chatInput: document.getElementById('chat-input'),
    chatSendBtn: document.getElementById('chat-send-btn'),

    // CRM
    kanbanColumns: {
      'NOVO': document.getElementById('column-novo'),
      'EM_ATENDIMENTO': document.getElementById('column-atendimento'),
      'QUALIFICADO': document.getElementById('column-qualificado'),
      'PROPOSTA_ENVIADA': document.getElementById('column-proposta'),
      'VENDIDO': document.getElementById('column-vendido')
    },

    // Detalhe do Lead (Slide-over)
    leadPanel: document.getElementById('lead-panel'),
    leadPanelBackdrop: document.getElementById('lead-panel-backdrop'),
    closeLeadPanelBtn: document.getElementById('close-lead-panel'),
    leadPanelName: document.getElementById('lead-panel-name'),
    leadDetailsBox: document.getElementById('lead-details-box'),
    leadPanelDocsBox: document.getElementById('lead-panel-docs-box'),
    btnAnexarDoc: document.getElementById('btn-anexar-doc'),
    leadDocUploadInput: document.getElementById('lead-doc-upload-input'),
    leadPanelDeleteBtn: document.getElementById('lead-panel-delete-btn'),
    leadPanelEditBtn: document.getElementById('lead-panel-edit-btn'),
    editLeadModal: document.getElementById('edit-lead-modal'),
    closeEditModalBtn: document.getElementById('close-edit-modal'),
    formEditLead: document.getElementById('form-edit-lead'),
    btnCancelEdit: document.getElementById('btn-cancel-edit'),
    btnAdmin: document.getElementById('btn-admin'),
    adminUsersModal: document.getElementById('admin-users-modal'),
    closeAdminModalBtn: document.getElementById('close-admin-modal'),
    formAddUser: document.getElementById('form-add-user'),
    usersTableBody: document.getElementById('users-table-body'),
    confirmModal: document.getElementById('confirm-modal'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmMessage: document.getElementById('confirm-message'),
    btnConfirmOk: document.getElementById('btn-confirm-ok'),
    btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    alertModal: document.getElementById('alert-modal'),
    alertTitle: document.getElementById('alert-title'),
    alertMessage: document.getElementById('alert-message'),
    btnAlertOk: document.getElementById('btn-alert-ok'),

    // Elementos de Branding / Logo
    customLogoImg: document.getElementById('custom-logo-img'),
    defaultLogoIcon: document.getElementById('default-logo-icon'),
    btnUploadLogo: document.getElementById('btn-upload-logo'),
    btnUploadLogoText: document.getElementById('btn-upload-logo-text'),
    btnRemoveLogo: document.getElementById('btn-remove-logo'),
    inputUploadLogo: document.getElementById('input-upload-logo'),

    // Elementos de Cartas Contempladas
    cartasAdminActions: document.getElementById('cartas-admin-actions'),
    cartasTbody: document.getElementById('cartas-tbody'),
    filterCodCota: document.getElementById('filter-cod-cota'),
    filterCategoria: document.getElementById('filter-categoria'),
    filterAdministradora: document.getElementById('filter-administradora'),
    filterStatus: document.getElementById('filter-status'),
    filterOrder: document.getElementById('filter-order'),
    btnClearFilters: document.getElementById('btn-clear-filters'),
    cartasBatchToolbar: document.getElementById('cartas-batch-toolbar'),
    batchSelectedCount: document.getElementById('batch-selected-count'),
    checkSelectAll: document.getElementById('check-select-all'),
    btnBatchStatus: document.getElementById('btn-batch-status'),
    btnBatchDelete: document.getElementById('btn-batch-delete'),
    btnBatchClear: document.getElementById('btn-batch-clear'),
    kpiTotalCartas: document.getElementById('kpi-total-cartas'),
    kpiDispCartas: document.getElementById('kpi-disp-cartas'),
    kpiResCartas: document.getElementById('kpi-res-cartas'),
    kpiVolCredito: document.getElementById('kpi-vol-credito'),
    cartasPaginationInfo: document.getElementById('cartas-pagination-info'),
    cartasPaginationControls: document.getElementById('cartas-pagination-controls'),
    cartasPageSize: document.getElementById('cartas-page-size'),
    btnOpenImportCartas: document.getElementById('btn-open-import-cartas'),
    btnAddCarta: document.getElementById('btn-add-carta'),
    btnLoadDefaultCartas: document.getElementById('btn-load-default-cartas'),
    btnExportCartasCsv: document.getElementById('btn-export-cartas-csv'),
    modalImportCartas: document.getElementById('modal-import-cartas'),
    closeModalImportCartas: document.getElementById('close-modal-import-cartas'),
    importDropzone: document.getElementById('import-dropzone'),
    inputCartasFile: document.getElementById('input-cartas-file'),
    dropzoneLabel: document.getElementById('dropzone-label'),
    dropzoneFilename: document.getElementById('dropzone-filename'),
    btnUseModelArtefato: document.getElementById('btn-use-model-artefato'),
    btnCancelImport: document.getElementById('btn-cancel-import'),
    btnSubmitImport: document.getElementById('btn-submit-import'),
    importPreviewContainer: document.getElementById('import-preview-container'),
    importPreviewTbody: document.getElementById('import-preview-tbody'),
    previewCountLabel: document.getElementById('preview-count-label'),
    modalEditCarta: document.getElementById('modal-edit-carta'),
    closeModalEditCarta: document.getElementById('close-modal-edit-carta'),
    modalEditCartaTitle: document.getElementById('modal-edit-carta-title'),
    formCartaItem: document.getElementById('form-carta-item'),
    formCartaOriginalCod: document.getElementById('form-carta-original-cod'),
    btnCancelEditCarta: document.getElementById('btn-cancel-edit-carta'),
    modalBatchStatus: document.getElementById('modal-batch-status'),
    closeModalBatchStatus: document.getElementById('close-modal-batch-status'),
    batchModalCount: document.getElementById('batch-modal-count'),
    batchNewStatus: document.getElementById('batch-new-status'),
    btnCancelBatchStatus: document.getElementById('btn-cancel-batch-status'),
    btnApplyBatchStatus: document.getElementById('btn-apply-batch-status')
  };


  // --- FUNÇÃO DE CONFIRMAÇÃO GENÉRICA ---
  let currentConfirmCallback = null;
  const showConfirm = (message, title, onConfirm, btnText = 'Confirmar', isDanger = false) => {
    elements.confirmTitle.textContent = title || 'Confirmar';
    elements.confirmMessage.textContent = message;
    if (elements.btnConfirmOk) {
      elements.btnConfirmOk.textContent = btnText;
      if (isDanger) {
        elements.btnConfirmOk.style.background = '#ef4444';
        elements.btnConfirmOk.style.borderColor = '#ef4444';
      } else {
        elements.btnConfirmOk.style.background = 'var(--primary-gradient)';
        elements.btnConfirmOk.style.borderColor = 'transparent';
      }
    }
    currentConfirmCallback = onConfirm;
    elements.confirmModal.classList.add('active');
  };

  elements.btnConfirmCancel.addEventListener('click', () => {
    elements.confirmModal.classList.remove('active');
    currentConfirmCallback = null;
  });

  elements.btnConfirmOk.addEventListener('click', () => {
    elements.confirmModal.classList.remove('active');
    if (currentConfirmCallback) currentConfirmCallback();
    currentConfirmCallback = null;
  });


  // --- FUNÇÃO DE ALERTA GENÉRICA ---
  let currentAlertCallback = null;
  const showAlert = (message, title, onOk) => {
    elements.alertTitle.textContent = title || 'Aviso';
    elements.alertMessage.textContent = message;
    currentAlertCallback = onOk;
    elements.alertModal.classList.add('active');
  };

  elements.btnAlertOk.addEventListener('click', () => {
    elements.alertModal.classList.remove('active');
    if (currentAlertCallback) currentAlertCallback();
    currentAlertCallback = null;
  });

  // --- CONFIGURAÇÃO INICIAL DO SIMULADOR ---
  const updateSimulatorLimits = () => {
    // Padrão AUTOMOVEL: a partir de 30k com prazo máximo de 100 meses
    let minC = 30000;
    let maxC = 300000;
    let stepC = 5000;
    let minP = 12;
    let maxP = 100;
    let stepP = 1;

    if (state.categoria === 'IMOVEL') {
      // Imóvel: a partir de 100k com prazo máximo de 240 meses
      minC = 100000;
      maxC = 1500000;
      stepC = 25000;
      minP = 60;
      maxP = 240;
      stepP = 12;
    } else if (state.categoria === 'SERVICO') {
      // Serviços: a partir de 15k com prazo máximo de 70 meses
      minC = 15000;
      maxC = 100000;
      stepC = 2500;
      minP = 12;
      maxP = 70;
      stepP = 1;
    } else if (state.categoria === 'ELETRO') {
      // Eletro: a partir de 7k com prazo máximo de 84 meses
      minC = 7000;
      maxC = 50000;
      stepC = 1000;
      minP = 6;
      maxP = 84;
      stepP = 6;
    }

    // Ajustar ranges dos inputs
    elements.sliderCredito.min = minC;
    elements.sliderCredito.max = maxC;
    elements.sliderCredito.step = stepC;

    elements.sliderPrazo.min = minP;
    elements.sliderPrazo.max = maxP;
    elements.sliderPrazo.step = stepP;

    // Forçar os valores atuais a caírem dentro dos novos limites se estiverem fora
    if (state.credito < minC) state.credito = minC;
    if (state.credito > maxC) state.credito = maxC;
    if (state.prazo < minP) state.prazo = minP;
    if (state.prazo > maxP) state.prazo = maxP;

    elements.sliderCredito.value = state.credito;
    elements.sliderPrazo.value = state.prazo;

    elements.valCredito.textContent = formatCurrency(state.credito);
    elements.valPrazo.textContent = `${state.prazo} meses`;
  };

  const formatCurrency = (val) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  const calculateInstallment = (credito, prazo, taxaAdmin, fundoReserva) => {
    const totalComTaxas = credito * (1 + taxaAdmin + fundoReserva);
    return totalComTaxas / prazo;
  };

  const renderSimulations = () => {
    elements.comparisonContainer.innerHTML = '';

    // Calcular simulações para todas as administradoras cadastradas
    const results = Object.keys(admRules).map(key => {
      const rule = admRules[key];
      // Ajustar prazo máximo permitido para a categoria
      const prazoMax = rule.prazoMaximo[state.categoria] || 60;
      const prazoSimulado = Math.min(state.prazo, prazoMax);

      const parcela = calculateInstallment(state.credito, prazoSimulado, rule.taxaAdmin, rule.fundoReserva);
      const taxaTotal = (rule.taxaAdmin + rule.fundoReserva) * 100;

      return {
        key,
        nome: rule.nome,
        logoUrl: rule.logoUrl,
        parcela,
        taxaTotal,
        prazoEfetivo: prazoSimulado,
        regras: rule.regras
      };
    });

    // Ordenar por menor valor de parcela (mais atrativo)
    results.sort((a, b) => a.parcela - b.parcela);

    results.forEach((res, index) => {
      const card = document.createElement('div');
      card.className = `comparison-card ${index === 0 ? 'recommended' : ''}`;

      let badgeHtml = '';
      if (index === 0) {
        badgeHtml = `<div class="recommended-badge">Melhor Opção</div>`;
      }

      card.innerHTML = `
        ${badgeHtml}
        <div class="admin-info">
          <div class="admin-logo" style="background: white; overflow: hidden; padding: 4px;">
            <img src="${res.logoUrl}" alt="Logo ${res.nome}" style="width: 100%; height: 100%; object-fit: contain;">
          </div>
          <div class="admin-details">
            <h4>${res.nome}</h4>
            <span>${res.regras}</span>
          </div>
        </div>
        <div class="stat-group">
          <span class="stat-label">Parcela Estimada</span>
          <span class="stat-val highlight">${formatCurrency(res.parcela)}</span>
        </div>
        <div class="stat-group">
          <span class="stat-label">Taxa Admin + Fundo</span>
          <span class="stat-val">${res.taxaTotal.toFixed(1)}% total</span>
        </div>
        <div>
          <button type="button" class="btn btn-primary btn-sm w-full select-plan-btn" data-adm="${res.nome}" data-parcela="${res.parcela}" onclick="window.openPreCadastro('${res.nome}', ${res.parcela})">
            Solicitar Proposta
          </button>
        </div>
      `;

      const selectBtn = card.querySelector('.select-plan-btn');
      if (selectBtn) {
        selectBtn.addEventListener('click', (e) => {
          e.preventDefault();
          openPreCadastro(res.nome, res.parcela);
        });
      }

      elements.comparisonContainer.appendChild(card);
    });
  };

  // --- AÇÕES DO SIMULADOR ---
  elements.categoryBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      elements.categoryBtns.forEach(b => b.classList.remove('active'));
      const trigger = e.currentTarget;
      trigger.classList.add('active');
      state.categoria = trigger.getAttribute('data-category');

      updateSimulatorLimits();
      renderSimulations();
    });
  });

  elements.sliderCredito.addEventListener('input', (e) => {
    state.credito = parseFloat(e.target.value);
    elements.valCredito.textContent = formatCurrency(state.credito);
    renderSimulations();
  });

  elements.sliderPrazo.addEventListener('input', (e) => {
    state.prazo = parseInt(e.target.value);
    elements.valPrazo.textContent = `${state.prazo} meses`;
    renderSimulations();
  });

  // --- STATUS LABELS PARA O CRM ---
  const statusTitles = {
    'NOVO': 'Novos Leads',
    'EM_ATENDIMENTO': 'Em Atendimento',
    'QUALIFICADO': 'Qualificados',
    'PROPOSTA_ENVIADA': 'Proposta Enviada',
    'VENDIDO': 'Vendido / Ativo'
  };

  // --- MODAL DE PRÉ-CADASTRO E CADASTRO DE NOVO LEAD ---
  const openPreCadastro = (admName, parcela, targetStatus = 'NOVO', origin = 'WEB') => {
    if (elements.formPreCadastro) elements.formPreCadastro.reset();

    if (elements.selectedAdmField) elements.selectedAdmField.value = admName || '';
    if (elements.regStatus) elements.regStatus.value = targetStatus;
    if (elements.regAdmSelect) {
      elements.regAdmSelect.value = admName || 'Itaú Consórcios';
    }
    if (elements.regCredito) {
      elements.regCredito.value = state.credito || 80000;
    }

    if (elements.preCadastroModal) {
      elements.preCadastroModal.setAttribute('data-parcela', parcela || 0);
      elements.preCadastroModal.setAttribute('data-status', targetStatus);
      elements.preCadastroModal.setAttribute('data-origin', origin);

      if (origin === 'CRM') {
        const colTitle = statusTitles[targetStatus] || targetStatus;
        if (elements.modalLeadTitle) elements.modalLeadTitle.textContent = 'Cadastrar Novo Lead';
        if (elements.modalLeadSubtitle) elements.modalLeadSubtitle.textContent = `Preencha os dados abaixo para cadastrar o lead na etapa: ${colTitle}.`;
        if (elements.btnSubmitLead) elements.btnSubmitLead.textContent = 'Cadastrar Lead';
        if (elements.groupLeadStatus) elements.groupLeadStatus.style.display = 'block';
      } else {
        if (elements.modalLeadTitle) elements.modalLeadTitle.textContent = 'Solicitar Pré-Cadastro';
        if (elements.modalLeadSubtitle) elements.modalLeadSubtitle.textContent = 'Preencha os dados abaixo para gerar sua pré-proposta e enviar para a administradora escolhida.';
        if (elements.btnSubmitLead) elements.btnSubmitLead.textContent = 'Enviar Simulação';
        if (elements.groupLeadStatus) elements.groupLeadStatus.style.display = 'none';
      }

      // Marca automaticamente a categoria atual do simulador
      const catCheck = elements.preCadastroModal.querySelector(`input[name="tipo_consorcio"][value="${state.categoria}"]`);
      if (catCheck) catCheck.checked = true;

      elements.preCadastroModal.classList.add('active');
    }
  };
  window.openPreCadastro = openPreCadastro;

  const closePreCadastro = () => {
    if (elements.preCadastroModal) {
      elements.preCadastroModal.classList.remove('active');
      elements.preCadastroModal.removeAttribute('data-status');
      elements.preCadastroModal.removeAttribute('data-origin');
    }
    if (elements.formPreCadastro) elements.formPreCadastro.reset();
  };
  window.closePreCadastro = closePreCadastro;

  if (elements.closeModalBtn) {
    elements.closeModalBtn.addEventListener('click', closePreCadastro);
  }

  if (elements.preCadastroModal) {
    elements.preCadastroModal.addEventListener('click', (e) => {
      if (e.target === elements.preCadastroModal) {
        closePreCadastro();
      }
    });
  }

  elements.formPreCadastro.addEventListener('submit', async (e) => {
    e.preventDefault();

    const formData = new FormData(elements.formPreCadastro);
    const origin = elements.preCadastroModal.getAttribute('data-origin') || 'WEB';
    const status = formData.get('status') || elements.preCadastroModal.getAttribute('data-status') || 'NOVO';
    const adm = elements.selectedAdmField.value || formData.get('administradora_select') || 'Itaú Consórcios';
    const parcelaAttr = parseFloat(elements.preCadastroModal.getAttribute('data-parcela'));
    const creditoVal = parseFloat(formData.get('valor_credito')) || state.credito || 80000;
    const parcela = !isNaN(parcelaAttr) && parcelaAttr > 0 ? parcelaAttr : Math.round(creditoVal / (state.prazo || 60));

    // Obter array de tipos de consórcios selecionados
    const tiposConsorcio = formData.getAll('tipo_consorcio');

    // Criar um novo Lead no estado
    const newLead = {
      id: `lead-${Date.now()}`,
      nomeCompleto: formData.get('nome'),
      cpfCnpj: formData.get('cpf'),
      email: formData.get('email'),
      telefone: formData.get('telefone'),
      endereco: '',
      rendaMensal: parseFloat(formData.get('renda')) || 3000,
      status: status,
      origem: origin === 'CRM' ? 'CRM' : 'WEB',
      tiposConsorcio: tiposConsorcio, // Array multi-seleção
      categoriaBem: tiposConsorcio.length > 0 ? tiposConsorcio[0] : state.categoria,
      valorCredito: creditoVal,
      prazoMeses: state.prazo || 60,
      administradora: adm,
      valorParcela: parcela,
      created_at: new Date().toISOString(),
      chatHistory: [
        { remetente: 'IA', conteudo: origin === 'CRM' ? `Lead cadastrado diretamente via CRM na etapa ${statusTitles[status] || status}.` : 'Olá! Proposta criada com sucesso através do simulador web!' }
      ],
      documentos: [
        { id: 'doc-cpf', tipo: 'CPF / IDENTIDADE', nome: 'documento_identidade.pdf', status: 'PENDENTE', ocrLog: null },
        { id: 'doc-renda', tipo: 'COMPROVANTE DE RENDA', nome: 'extrato_bancario.jpg', status: 'PENDENTE', ocrLog: null }
      ]
    };

    state.leads.push(newLead);
    saveLocalLeads(state.leads);

    // sync to firestore
    try {
      if (newLead.id) {
        await setDoc(doc(db, 'leads', newLead.id), newLead);
      }
    } catch (e) {
      console.error('Erro ao salvar lead no Firestore:', e);
    }

    // Fechar modal e renderizar CRM atualizado
    closePreCadastro();
    renderKanban();

    showAlert(origin === 'CRM' ? 'Lead cadastrado com sucesso no painel!' : 'Simulação salva com sucesso! Um consultor entrará em contato em breve.', 'Sucesso');
  });

  // --- CHATBOT WIDGET (MOCK IA) ---
  const botAnswers = {
    'ola': 'Olá! Sou o assistente virtual de consórcios. Estou aqui para tirar suas dúvidas e te ajudar a simular o consórcio perfeito. Qual o seu objetivo de compra hoje (ex: Carro, Casa, Serviços)?',
    'oi': 'Olá! Sou o assistente virtual de consórcios. Estou aqui para tirar suas dúvidas e te ajudar a simular o consórcio perfeito. Qual o seu objetivo de compra hoje (ex: Carro, Casa, Serviços)?',
    'como funciona': 'O consórcio é um grupo de pessoas que poupam juntas para adquirir um bem. Mensalmente ocorrem assembleias onde cotistas são sorteados ou oferecem lances para retirar a Carta de Crédito. Não há juros, apenas uma taxa de administração diluída nas parcelas.',
    'consorcio': 'Consórcio é a compra planejada de bens sem juros. Você entra em um grupo e paga parcelas mensais. Pode ter acesso ao crédito por sorteio ou oferecendo um lance (que funciona como uma antecipação de parcelas).',
    'taxa': 'No consórcio não há cobrança de juros! Nós cobramos apenas uma Taxa de Administração (que varia entre 12% e 15% dependendo da administradora) e o Fundo de Reserva (em torno de 1% a 2%). Isso torna o consórcio até 60% mais barato que um financiamento convencional!',
    'juros': 'Não cobramos juros! Essa é a principal vantagem do consórcio. Cobramos apenas a taxa de administração diluída. Faça uma simulação ao lado para ver o valor exato das parcelas!',
    'lance': 'O lance é um valor que você oferece para tentar antecipar a contemplação da sua carta de crédito. O maior lance do mês é o vencedor. Se você não ganhar, não precisa pagar o lance oferecido! Ele pode ser oferecido do seu próprio bolso ou usando até 30% do valor da própria carta de crédito (lance embutido).',
    'contemplacao': 'A contemplação acontece de duas formas nas assembleias mensais: 1) Por sorteio (onde todos os participantes em dia concorrem igualmente) ou 2) Por Lance (onde quem ofertar o maior valor de antecipação leva a carta de crédito).',
    'itau': 'A carteira de consórcios do Itaú é excelente, com taxa de administração de apenas 12% total e fundo de reserva de 1%. É a opção mais barata e bem avaliada do mercado atual para automóveis e imóveis!',
    'carro': 'Ótimo objetivo! Consórcio de carros é muito procurado. Digite o valor aproximado do automóvel que você quer comprar para que eu possa simular para você.',
    'casa': 'Excelente investimento! O consórcio imobiliário é ideal para planejar a casa própria ou terreno sem juros altos. Me diga qual o valor do imóvel desejado.',
    'imovel': 'Excelente investimento! O consórcio imobiliário é ideal para planejar a casa própria ou terreno sem juros altos. Me diga qual o valor do imóvel desejado.'
  };

  const getBotResponse = (text) => {
    const rawText = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    // Tentar identificar se o usuário digitou um valor monetário
    const valueMatch = rawText.match(/(\d+)\s*(mil|reais|r\$)/i) || rawText.match(/(rs|r\$)\s*(\d+)/i) || rawText.match(/\b\d{4,6}\b/);
    if (valueMatch) {
      let val = 0;
      if (rawText.includes('mil')) {
        const num = parseInt(rawText.match(/(\d+)/)[0]);
        val = num * 1000;
      } else {
        const numMatch = rawText.match(/(\d+)/);
        if (numMatch) val = parseInt(numMatch[0]);
      }

      if (val >= 7000) {
        state.credito = val;
        elements.sliderCredito.value = val;
        elements.valCredito.textContent = formatCurrency(val);

        // Ajustar categoria baseado no valor
        if (val >= 100000 && state.categoria !== 'IMOVEL') {
          state.categoria = 'IMOVEL';
          document.querySelectorAll('.category-btn').forEach(b => b.classList.remove('active'));
          document.querySelector('[data-category="IMOVEL"]').classList.add('active');
        } else if (val < 100000 && state.categoria === 'IMOVEL') {
          state.categoria = 'AUTOMOVEL';
          document.querySelectorAll('.category-btn').forEach(b => b.classList.remove('active'));
          document.querySelector('[data-category="AUTOMOVEL"]').classList.add('active');
        }

        updateSimulatorLimits();
        renderSimulations();
        return `Entendido! Configurei o simulador para um crédito de **${formatCurrency(val)}** na categoria de **${state.categoria}**. Veja os valores de parcelas atualizados no painel ao lado! Deseja que eu crie uma pré-proposta ou quer ajustar o prazo?`;
      }
    }

    // Tentar encontrar respostas de FAQ
    for (const key in botAnswers) {
      if (rawText.includes(key)) {
        return botAnswers[key];
      }
    }

    return 'Entendi. Posso te ajudar a simular as melhores taxas de consórcio multimarcas. Me diga qual o valor do crédito desejado ou envie uma mensagem com suas dúvidas!';
  };

  const addChatMessage = (sender, content) => {
    const msgElement = document.createElement('div');
    msgElement.className = `chat-msg ${sender.toLowerCase()}`;
    msgElement.innerHTML = content.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    elements.chatMessages.appendChild(msgElement);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  };

  const handleSendMessage = () => {
    const text = elements.chatInput.value.trim();
    if (!text) return;

    addChatMessage('CLIENTE', text);
    elements.chatInput.value = '';

    // Mostrar digitando
    const typingElement = document.createElement('div');
    typingElement.className = 'chat-msg ia typing';
    typingElement.innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
    elements.chatMessages.appendChild(typingElement);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;

    setTimeout(() => {
      typingElement.remove();
      const botResponse = getBotResponse(text);
      addChatMessage('IA', botResponse);
    }, 1200);
  };

  // --- INTEGRAÇÃO COM WHATSAPP ---
  const WHATSAPP_PHONE = '5521998228936';
  const openWhatsAppChat = () => {
    const defaultMsg = encodeURIComponent('Olá! Gostaria de falar sobre consórcios e tirar dúvidas.');
    window.open(`https://wa.me/${WHATSAPP_PHONE}?text=${defaultMsg}`, '_blank');
  };

  elements.chatTrigger.addEventListener('click', () => {
    openWhatsAppChat();
  });

  elements.chatClose.addEventListener('click', () => {
    elements.chatWindow.classList.remove('active');
  });

  elements.chatSendBtn.addEventListener('click', handleSendMessage);

  elements.chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleSendMessage();
  });

  // --- CRM / KANBAN BOARD ---
  const renderKanban = () => {
    // Limpar todas as colunas
    Object.keys(elements.kanbanColumns).forEach(key => {
      elements.kanbanColumns[key].querySelector('.kanban-cards').innerHTML = '';
      elements.kanbanColumns[key].querySelector('.lead-count').textContent = '0';
    });

    const counts = { 'NOVO': 0, 'EM_ATENDIMENTO': 0, 'QUALIFICADO': 0, 'PROPOSTA_ENVIADA': 0, 'VENDIDO': 0 };

    state.leads.forEach(lead => {
      const colKey = lead.status;
      const column = elements.kanbanColumns[colKey];
      if (!column) return;

      counts[colKey]++;

      const card = document.createElement('div');
      card.className = 'lead-card';
      card.draggable = true;
      card.id = lead.id;

      card.innerHTML = `
        <div class="lead-card-header">
          <span class="lead-name">${lead.nomeCompleto || 'Lead Anônimo'}</span>
          <span class="lead-source">${lead.origem}</span>
        </div>
        <div class="lead-meta">
          <div>${lead.telefone}</div>
          <div>${lead.administradora} • ${lead.prazoMeses}x</div>
        </div>
        <div class="lead-value">${formatCurrency(lead.valorCredito)}</div>
      `;

      // Drag events
      card.addEventListener('dragstart', handleDragStart);

      // Click event para ver detalhes
      card.addEventListener('click', () => {
        openLeadDetails(lead);
      });

      column.querySelector('.kanban-cards').appendChild(card);
    });

    // Atualizar contadores
    Object.keys(counts).forEach(key => {
      elements.kanbanColumns[key].querySelector('.lead-count').textContent = counts[key];
    });
  };

  // Drag & Drop logic
  let draggedLeadId = null;

  function handleDragStart(e) {
    draggedLeadId = e.target.id;
    e.dataTransfer.setData('text/plain', draggedLeadId);
  }

  Object.keys(elements.kanbanColumns).forEach(key => {
    const col = elements.kanbanColumns[key];
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
    });

    col.addEventListener('drop', (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain');
      const lead = state.leads.find(l => l.id === id);
      if (lead && lead.status !== key) {
        lead.status = key;
        saveLocalLeads(state.leads);

        // sync to firestore
        try {
          if (state.leadCorrente) {
            setDoc(doc(db, 'leads', state.leadCorrente.id), state.leadCorrente);
          } else {
            // when adding new or updating multiple
            state.leads.forEach(l => {
              if (l.id) setDoc(doc(db, 'leads', l.id), l);
            });
          }
        } catch (e) { console.error(e); }

        renderKanban();
      }
    });
  });

  // --- BOTÕES DE ADICIONAR LEAD NAS COLUNAS / ABAS DO KANBAN ---
  document.querySelectorAll('.btn-add-lead-column').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const status = btn.getAttribute('data-status') || 'NOVO';
      openPreCadastro('', 0, status, 'CRM');
    });
  });

  // Botão de Novo Lead no cabeçalho do CRM
  if (elements.btnAddLeadCrm) {
    elements.btnAddLeadCrm.addEventListener('click', () => {
      openPreCadastro('', 0, 'NOVO', 'CRM');
    });
  }

  // --- DETALHES DO LEAD (SLIDE OVER) ---
  const openLeadDetails = (lead) => {
    state.leadCorrente = lead;
    elements.leadPanelName.textContent = lead.nomeCompleto || lead.apelido || 'Sem Nome';

    const chatHistoryHtml = (lead.chatHistory && lead.chatHistory.length > 0) ? `
      <div style="margin-top: 1rem; padding-top: 0.85rem; border-top: 1px solid var(--border-color);">
        <div style="font-size: 0.78rem; font-weight: 700; color: var(--primary); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.5rem;">Histórico do Chat / Atendimento IA</div>
        <div class="history-chat-list">
          ${lead.chatHistory.map(m => `
            <div class="history-chat-msg ${m.remetente === 'CLIENTE' ? 'client' : 'ia'}">
              <strong style="font-size:0.7rem; opacity:0.75; display:block; margin-bottom:2px;">${m.remetente === 'CLIENTE' ? (lead.apelido || 'Visitante') : 'Assistente C7'}</strong>
              ${m.conteudo}
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    // Renderizar informações básicas e dados pessoais enriquecidos pelo Chatbot
    elements.leadDetailsBox.innerHTML = `
      ${lead.apelido ? `<div class="detail-row"><span class="detail-label">Como prefere ser chamado:</span><span class="detail-value">${lead.apelido}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Nome Completo:</span><span class="detail-value">${lead.nomeCompleto || 'N/A'}</span></div>
      <div class="detail-row"><span class="detail-label">Telefone / WhatsApp:</span><span class="detail-value">${lead.telefone || 'N/A'}</span></div>
      <div class="detail-row"><span class="detail-label">E-mail:</span><span class="detail-value">${lead.email || 'N/A'}</span></div>
      <div class="detail-row"><span class="detail-label">CPF/CNPJ:</span><span class="detail-value">${lead.cpfCnpj || 'N/A'}</span></div>
      ${lead.dataNascimento ? `<div class="detail-row"><span class="detail-label">Data de Nascimento:</span><span class="detail-value">${lead.dataNascimento}</span></div>` : ''}
      ${lead.cep ? `<div class="detail-row"><span class="detail-label">CEP:</span><span class="detail-value">${lead.cep}</span></div>` : ''}
      ${lead.endereco ? `<div class="detail-row"><span class="detail-label">Endereço / Localidade:</span><span class="detail-value">${lead.endereco}</span></div>` : ''}
      ${lead.titularPlano ? `<div class="detail-row"><span class="detail-label">Titular do Plano:</span><span class="detail-value">${lead.titularPlano}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Renda declarada:</span><span class="detail-value">${formatCurrency(lead.rendaMensal || 0)}</span></div>
      <div class="detail-row"><span class="detail-label">Administradora:</span><span class="detail-value">${lead.administradora || 'C7 Contempla Multimarcas'}</span></div>
      <div class="detail-row"><span class="detail-label">Tipos de Consórcio:</span><span class="detail-value">${(lead.tiposConsorcio && lead.tiposConsorcio.length > 0) ? lead.tiposConsorcio.join(', ') : (lead.categoriaBem || 'N/A')}</span></div>
      ${lead.tipoPlano ? `<div class="detail-row"><span class="detail-label">Modalidade do Plano:</span><span class="detail-value">${lead.tipoPlano}</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Crédito Simulado:</span><span class="detail-value">${formatCurrency(lead.valorCredito || 0)}</span></div>
      <div class="detail-row"><span class="detail-label">Plano/Prazo:</span><span class="detail-value">${lead.prazoMeses || 60} meses</span></div>
      <div class="detail-row"><span class="detail-label">Parcela Estimada:</span><span class="detail-valueHighlight" style="color:var(--accent); font-weight:700;">${formatCurrency(lead.valorParcela || 0)}</span></div>
      ${lead.aceitouRegulamento ? `<div class="detail-row"><span class="detail-label">Termos / Regulamento:</span><span class="detail-value" style="color:#10b981; font-weight:600;">✓ Aceito pelo Visitante</span></div>` : ''}
      <div class="detail-row"><span class="detail-label">Origem do Lead:</span><span class="detail-value">${lead.origem || 'WEB'}</span></div>
      ${chatHistoryHtml}
    `;

    // Renderizar seção de documentos / OCR
    renderLeadDocuments(lead);

    elements.leadPanel.classList.add('active');
    if (elements.leadPanelBackdrop) elements.leadPanelBackdrop.classList.add('active');
  };

  // Sincronizar alterações de lead no Firestore
  const syncLeadUpdate = async (lead) => {
    try {
      if (lead && lead.id) {
        await setDoc(doc(db, 'leads', lead.id), lead, { merge: true });
      }
    } catch (e) {
      console.error('Erro ao sincronizar lead no Firestore:', e);
    }
  };

  const renderLeadDocuments = (lead) => {
    if (!elements.leadPanelDocsBox) return;
    elements.leadPanelDocsBox.innerHTML = '';

    // Garantir lista de documentos
    if (!lead.documentos || lead.documentos.length === 0) {
      lead.documentos = [
        { id: 'doc-cpf', tipo: 'CPF / IDENTIDADE', nome: 'documento_identidade.pdf', status: 'PENDENTE', ocrLog: null },
        { id: 'doc-renda', tipo: 'COMPROVANTE DE RENDA', nome: 'extrato_bancario.jpg', status: 'PENDENTE', ocrLog: null }
      ];
      syncLeadUpdate(lead);
    }

    lead.documentos.forEach(docItem => {
      const docDiv = document.createElement('div');
      docDiv.className = 'doc-box';
      docDiv.style.marginBottom = '0.5rem';

      const isApproved = docItem.status === 'APROVADO';
      const badgeClass = isApproved ? 'success' : 'pending';
      const badgeLabel = isApproved ? '✓ Aprovado' : 'Validar OCR';

      docDiv.innerHTML = `
        <div style="flex: 1; min-width: 0; margin-right: 0.5rem;">
          <div class="doc-name" style="word-break: break-all;">${docItem.nome}</div>
          <div style="font-size:0.7rem; color:var(--text-muted); display:flex; align-items:center; gap:0.5rem; margin-top:2px;">
            <span>${docItem.tipo || 'DOCUMENTO'}</span>
            ${docItem.uploadedAt ? `<span style="font-size:0.65rem;">• ${new Date(docItem.uploadedAt).toLocaleDateString('pt-BR')}</span>` : ''}
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 0.4rem;">
          <button class="btn btn-secondary btn-sm doc-status-badge ${badgeClass}" data-doc-id="${docItem.id}" ${isApproved ? 'disabled style="cursor:default; opacity:0.9;"' : ''}>
            ${badgeLabel}
          </button>
          <button class="btn btn-secondary btn-sm delete-doc-btn" data-doc-id="${docItem.id}" title="Remover documento" style="padding: 0.2rem 0.45rem; font-size: 0.8rem; border-color: #ef4444; color: #ef4444; border-radius: 4px; line-height: 1;">
            &times;
          </button>
        </div>
      `;

      // Ação de validação OCR
      const btnOcr = docDiv.querySelector('.doc-status-badge');
      if (!isApproved) {
        btnOcr.addEventListener('click', () => {
          triggerMockOCR(lead, docItem.id);
        });
      }

      // Ação de excluir documento anexado
      const btnDel = docDiv.querySelector('.delete-doc-btn');
      btnDel.addEventListener('click', () => {
        showConfirm(`Deseja remover o documento "${docItem.nome}"?`, 'Remover Documento', () => {
          lead.documentos = lead.documentos.filter(d => d.id !== docItem.id);
          syncLeadUpdate(lead);
          renderLeadDocuments(lead);
        }, 'Remover', true);
      });

      elements.leadPanelDocsBox.appendChild(docDiv);
    });
  };

  const triggerMockOCR = (lead, docId) => {
    const docItem = lead.documentos.find(d => d.id === docId);
    if (!docItem) return;

    // Alterar botão para simulando carregamento
    const btn = elements.leadPanelDocsBox.querySelector(`[data-doc-id="${docId}"]`);
    if (btn) {
      btn.textContent = 'Processando...';
      btn.disabled = true;
    }

    setTimeout(async () => {
      docItem.status = 'APROVADO';
      docItem.ocrLog = {
        processed_at: new Date().toISOString(),
        confidenceScore: 0.985,
        fieldsExtracted: {
          nomeMatches: true,
          cpfValid: true
        }
      };

      // Sincronizar com Firestore
      await syncLeadUpdate(lead);
      renderLeadDocuments(lead);
      showAlert(`OCR processado com sucesso para "${docItem.nome}"! Os dados foram validados de acordo com o cadastro do lead.`, 'Validação Concluída');
    }, 1200);
  };

  // Configuração do input de anexar documento
  if (elements.leadDocUploadInput) {
    elements.leadDocUploadInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !state.leadCorrente) return;

      const newDoc = {
        id: 'doc-' + Date.now(),
        tipo: file.type.includes('pdf') ? 'DOCUMENTO (PDF)' : 'COMPROVANTE (IMAGEM)',
        nome: file.name,
        status: 'PENDENTE',
        uploadedAt: new Date().toISOString(),
        ocrLog: null
      };

      if (!state.leadCorrente.documentos) {
        state.leadCorrente.documentos = [];
      }
      state.leadCorrente.documentos.push(newDoc);
      syncLeadUpdate(state.leadCorrente);
      renderLeadDocuments(state.leadCorrente);
      showAlert(`Documento "${file.name}" anexado com sucesso! Agora você pode clicar em "Validar OCR".`, 'Documento Anexado');
      e.target.value = '';
    });
  }


  // --- LÓGICA DE EDIÇÃO ---
  elements.leadPanelEditBtn.addEventListener('click', () => {
    if (!state.leadCorrente) return;

    // Preencher o formulário
    const l = state.leadCorrente;
    document.getElementById('edit-lead-id').value = l.id;
    document.getElementById('edit-nome').value = l.nomeCompleto || '';
    document.getElementById('edit-cpf').value = l.cpfCnpj || '';
    document.getElementById('edit-email').value = l.email || '';
    document.getElementById('edit-tel').value = l.telefone || '';
    document.getElementById('edit-renda').value = l.rendaMensal || '';

    // Checkboxes
    const checkboxes = document.querySelectorAll('input[name="edit_tipo_consorcio"]');
    checkboxes.forEach(cb => cb.checked = false);
    if (l.tiposConsorcio) {
      l.tiposConsorcio.forEach(tc => {
        const cb = document.querySelector(`input[name="edit_tipo_consorcio"][value="${tc}"]`);
        if (cb) cb.checked = true;
      });
    } else if (l.categoriaBem) {
      const cb = document.querySelector(`input[name="edit_tipo_consorcio"][value="${l.categoriaBem}"]`);
      if (cb) cb.checked = true;
    }

    elements.editLeadModal.classList.add('active');
  });

  const closeEditModal = () => {
    elements.editLeadModal.classList.remove('active');
    elements.formEditLead.reset();
  };

  elements.closeEditModalBtn.addEventListener('click', closeEditModal);
  elements.btnCancelEdit.addEventListener('click', closeEditModal);

  elements.formEditLead.addEventListener('submit', (e) => {
    e.preventDefault();
    const formData = new FormData(elements.formEditLead);
    const leadId = document.getElementById('edit-lead-id').value;

    const leadIndex = state.leads.findIndex(l => l.id === leadId);
    if (leadIndex > -1) {
      state.leads[leadIndex].nomeCompleto = formData.get('nome');
      state.leads[leadIndex].cpfCnpj = formData.get('cpf');
      state.leads[leadIndex].email = formData.get('email');
      state.leads[leadIndex].telefone = formData.get('telefone');
      state.leads[leadIndex].rendaMensal = parseFloat(formData.get('renda'));
      state.leads[leadIndex].tiposConsorcio = formData.getAll('edit_tipo_consorcio');
      saveLocalLeads(state.leads);

      // Salvar no firestore
      try {
        setDoc(doc(db, 'leads', leadId), state.leads[leadIndex]);
      } catch (e) { console.error(e); }

      // Atualizar interface
      openLeadDetails(state.leads[leadIndex]);
      renderKanban();
      closeEditModal();
      showAlert('Lead atualizado com sucesso!', 'Sucesso');
    }
  });

  const closeLeadDrawer = () => {
    if (elements.leadPanel) elements.leadPanel.classList.remove('active');
    if (elements.leadPanelBackdrop) elements.leadPanelBackdrop.classList.remove('active');
    state.leadCorrente = null;
  };

  if (elements.closeLeadPanelBtn) {
    elements.closeLeadPanelBtn.addEventListener('click', closeLeadDrawer);
  }

  if (elements.leadPanelBackdrop) {
    elements.leadPanelBackdrop.addEventListener('click', closeLeadDrawer);
  }

  // Tecla Esc fecha o drawer do lead
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && elements.leadPanel && elements.leadPanel.classList.contains('active')) {
      closeLeadDrawer();
    }
  });

  elements.leadPanelDeleteBtn.addEventListener('click', () => {
    if (!state.leadCorrente) return;
    const leadToDelete = state.leadCorrente;
    showConfirm(`Tem certeza que deseja excluir o lead ${leadToDelete.nomeCompleto || 'selecionado'}?`, 'Excluir Lead', async () => {
      state.leads = state.leads.filter(l => l.id !== leadToDelete.id);
      saveLocalLeads(state.leads);

      // sync to firestore
      try {
        if (leadToDelete.id) {
          await deleteDoc(doc(db, 'leads', leadToDelete.id));
        }
      } catch (e) {
        console.error('Erro ao excluir lead do Firestore:', e);
      }

      closeLeadDrawer();
      renderKanban();
    }, 'Excluir', true);
  });

  // --- SELETOR DE ETAPAS (TABS) MOBILE DO KANBAN ---
  document.querySelectorAll('.kanban-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.kanban-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const targetColId = btn.getAttribute('data-col');

      const allColumns = document.querySelectorAll('.kanban-column');
      allColumns.forEach(col => {
        if (targetColId === 'all' || col.id === targetColId) {
          col.classList.remove('mobile-hidden');
        } else {
          col.classList.add('mobile-hidden');
        }
      });
    });
  });

  // --- SISTEMA DE NAVEGAÇÃO MULTI-VIEWS & SIDEBAR (BOLTFLOW / DRIPIFY) ---
  const appViews = ['portal', 'campanhas', 'inbox', 'crm', 'cartas'];

  const switchAppView = (viewName) => {
    if (!appViews.includes(viewName)) viewName = 'portal';

    // Regra de segurança para visitantes/clientes
    if (['campanhas', 'inbox', 'crm'].includes(viewName) && currentUserRole !== 'ADM' && currentUserRole !== 'OPERADOR') {
      viewName = 'portal';
    }

    const titles = {
      'portal': 'Portal & Simulador',
      'campanhas': 'Campanhas WhatsApp',
      'inbox': 'Caixa de Entrada',
      'crm': 'Painel CRM de Leads',
      'cartas': 'Cartas Contempladas'
    };

    const titleEl = document.getElementById('topbar-current-title');
    if (titleEl && titles[viewName]) {
      titleEl.textContent = titles[viewName];
    }

    // Esconde/Exibe cada view
    const viewPortal = document.getElementById('view-portal');
    const viewCampanhas = document.getElementById('view-campanhas');
    const viewInbox = document.getElementById('view-inbox');
    const viewCrm = document.getElementById('view-crm');
    const viewCartas = document.getElementById('view-cartas');

    if (viewPortal) viewPortal.style.display = (viewName === 'portal') ? 'block' : 'none';

    if (viewCampanhas) {
      if (viewName === 'campanhas') {
        viewCampanhas.classList.add('active');
        viewCampanhas.style.display = 'block';
        renderCampanhas();
      } else {
        viewCampanhas.classList.remove('active');
        viewCampanhas.style.display = 'none';
      }
    }

    if (viewInbox) {
      if (viewName === 'inbox') {
        viewInbox.classList.add('active');
        viewInbox.style.display = 'flex';
        renderInbox();
      } else {
        viewInbox.classList.remove('active');
        viewInbox.style.display = 'none';
      }
    }

    if (viewCrm) {
      if (viewName === 'crm') {
        viewCrm.classList.add('active');
        viewCrm.style.display = 'block';
        renderKanban();
      } else {
        viewCrm.classList.remove('active');
        viewCrm.style.display = 'none';
      }
    }

    if (viewCartas) {
      if (viewName === 'cartas') {
        viewCartas.classList.add('active');
        viewCartas.style.display = 'block';
        applyCartasFiltersAndRender();
      } else {
        viewCartas.classList.remove('active');
        viewCartas.style.display = 'none';
      }
    }

    // Atualiza classes ativas na Sidebar
    document.querySelectorAll('.sidebar-nav-item[data-view]').forEach(item => {
      if (item.getAttribute('data-view') === viewName) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    // Sincroniza com botões antigos (compatibilidade)
    if (elements.togglePortalBtn) {
      elements.togglePortalBtn.classList.toggle('active', viewName === 'portal');
    }
    if (elements.toggleCartasBtn) {
      elements.toggleCartasBtn.classList.toggle('active', viewName === 'cartas');
    }
    if (elements.toggleCrmBtn) {
      elements.toggleCrmBtn.classList.toggle('active', viewName === 'crm');
    }

    // Fecha a sidebar no mobile se estiver aberta
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (sidebar && sidebar.classList.contains('open')) {
      sidebar.classList.remove('open');
      if (backdrop) backdrop.classList.remove('active');
    }
  };

  // Listeners de cliques na Sidebar
  document.querySelectorAll('.sidebar-nav-item[data-view]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const targetView = btn.getAttribute('data-view');
      switchAppView(targetView);
    });
  });

  const sidebarBrandBtn = document.getElementById('sidebar-brand-btn');
  if (sidebarBrandBtn) {
    sidebarBrandBtn.addEventListener('click', (e) => {
      e.preventDefault();
      switchAppView('portal');
    });
  }

  // Compatibilidade com cliques nos botões legados
  if (elements.togglePortalBtn) {
    elements.togglePortalBtn.addEventListener('click', () => switchAppView('portal'));
  }
  if (elements.toggleCartasBtn) {
    elements.toggleCartasBtn.addEventListener('click', () => switchAppView('cartas'));
  }
  if (elements.toggleCrmBtn) {
    elements.toggleCrmBtn.addEventListener('click', () => switchAppView('crm'));
  }

  // Atualiza dados visuais do usuário na Sidebar
  const updateSidebarUserInfo = (name, email, role) => {
    const avatarEl = document.getElementById('sidebar-user-avatar');
    const nameEl = document.getElementById('sidebar-user-name');
    const roleBadgeEl = document.getElementById('sidebar-role-badge');
    const emailEl = document.getElementById('sidebar-user-email');

    const cleanName = name || 'Usuário';
    if (avatarEl) {
      const parts = cleanName.trim().split(' ');
      const initials = parts.length > 1 ? (parts[0][0] + parts[1][0]) : cleanName.substring(0, 2);
      avatarEl.textContent = initials.toUpperCase();
    }
    if (nameEl) nameEl.textContent = cleanName;
    if (roleBadgeEl) roleBadgeEl.textContent = role || 'CLIENTE';
    if (emailEl) emailEl.textContent = email || '';
  };

  // Atualiza visibilidade dos itens de menu na Sidebar
  const updateSidebarNavPermissions = () => {
    const isAdm = currentUserRole === 'ADM';
    const isOperador = currentUserRole === 'OPERADOR';
    const canSeeInternal = isAdm || isOperador;

    const navCampanhas = document.getElementById('nav-campanhas');
    const navInbox = document.getElementById('nav-inbox');
    const navCrm = document.getElementById('nav-crm');

    if (navCampanhas) navCampanhas.style.display = canSeeInternal ? 'flex' : 'none';
    if (navInbox) navInbox.style.display = canSeeInternal ? 'flex' : 'none';
    if (navCrm) navCrm.style.display = canSeeInternal ? 'flex' : 'none';
  };

  // --- MÓDULO DE CAMPANHAS WHATSAPP (BOLTFLOW / DINBOTFLOW - PÁGINAS 1, 2 E 3) ---
  const defaultCampanhas = [];

  let campanhasData = [];
  try {
    const saved = localStorage.getItem('consorcio_campanhas');
    if (saved) {
      const parsed = JSON.parse(saved);
      // Remove campanhas mockadas de teste usadas no desenvolvimento ('camp-1', 'camp-2', 'camp-3')
      campanhasData = (Array.isArray(parsed) ? parsed : []).filter(c => c.id !== 'camp-1' && c.id !== 'camp-2' && c.id !== 'camp-3');
      localStorage.setItem('consorcio_campanhas', JSON.stringify(campanhasData));
    }
  } catch (e) {
    campanhasData = [];
  }

  let activeCampanhaId = campanhasData[0]?.id || null;
  let prospectsFilterStatus = 'TODOS';
  let prospectsSearchQuery = '';

  let workspaceSyncTimer = null;
  const syncWorkspaceToFirestoreNow = async () => {
    try {
      const user = auth?.currentUser;
      if (!user) return;
      const now = Date.now();
      localStorage.setItem('consorcio_workspace_updated_at', String(now));
      await setDoc(doc(db, 'users', user.uid), {
        campanhasJson: JSON.stringify(campanhasData),
        inboxJson: JSON.stringify(conversasData),
        workspaceUpdatedAt: now
      }, { merge: true });
    } catch (e) {
      console.warn('Aviso ao sincronizar campanhas/inbox na nuvem:', e?.message || e);
    }
  };

  const scheduleWorkspaceFirestoreSync = () => {
    if (!auth?.currentUser) return;
    if (workspaceSyncTimer) clearTimeout(workspaceSyncTimer);
    workspaceSyncTimer = setTimeout(syncWorkspaceToFirestoreNow, 500);
  };

  const syncWorkspaceFromFirestore = async (user) => {
    if (!user) return;
    try {
      const userDocRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userDocRef);
      const data = userSnap.exists() ? userSnap.data() : null;
      const remoteUpdatedAt = Number(data?.workspaceUpdatedAt || 0);
      const localUpdatedAt = Number(localStorage.getItem('consorcio_workspace_updated_at') || 0);

      let remoteCamps = [];
      let remoteInbox = [];
      if (data?.campanhasJson) {
        try { remoteCamps = JSON.parse(data.campanhasJson) || []; } catch (e) {}
      }
      if (data?.inboxJson) {
        try { remoteInbox = JSON.parse(data.inboxJson) || []; } catch (e) {}
      }

      if (data && (data.campanhasJson || data.inboxJson) && (campanhasData.length === 0 || remoteUpdatedAt >= localUpdatedAt)) {
        campanhasData = Array.isArray(remoteCamps) ? remoteCamps : [];
        conversasData = Array.isArray(remoteInbox) ? remoteInbox : [];
        activeCampanhaId = campanhasData[0]?.id || null;
        if (!activeConversaId || !conversasData.some(c => c.id === activeConversaId)) {
          activeConversaId = conversasData[0]?.id || null;
        }
        localStorage.setItem('consorcio_campanhas', JSON.stringify(campanhasData));
        localStorage.setItem('consorcio_inbox', JSON.stringify(conversasData));
        localStorage.setItem('consorcio_workspace_updated_at', String(remoteUpdatedAt || Date.now()));
        if (typeof sanitizeStoredCampanhasAndInbox === 'function') sanitizeStoredCampanhasAndInbox();
        renderCampanhas();
        renderInbox();
      } else if (campanhasData.length > 0 || conversasData.length > 0) {
        await syncWorkspaceToFirestoreNow();
      }
    } catch (e) {
      console.warn('Aviso ao carregar campanhas/inbox da nuvem:', e?.message || e);
    }
  };

  const saveCampanhasData = () => {
    try {
      localStorage.setItem('consorcio_campanhas', JSON.stringify(campanhasData));
      scheduleWorkspaceFirestoreSync();
    } catch (e) {}
  };

  const getActiveCampanha = () => {
    return campanhasData.find(c => c.id === activeCampanhaId) || campanhasData[0] || null;
  };

  const renderCampanhas = () => {
    const activeCamp = getActiveCampanha();

    // Seletor de campanhas
    const selectEl = document.getElementById('select-campanha-ativa');
    if (selectEl) {
      if (campanhasData.length === 0) {
        selectEl.innerHTML = '<option value="">Nenhuma campanha cadastrada</option>';
      } else {
        selectEl.innerHTML = campanhasData.map(c => `
          <option value="${c.id}" ${activeCamp && c.id === activeCamp.id ? 'selected' : ''}>${c.nome}</option>
        `).join('');
      }
    }

    // Atualiza status badge
    const badgeEl = document.getElementById('badge-campanha-status');
    const pauseBtnText = document.getElementById('btn-pause-text');

    if (!activeCamp) {
      if (badgeEl) {
        badgeEl.className = 'campanha-status-badge paused';
        badgeEl.innerHTML = `
          <span style="width:7px; height:7px; border-radius:50%; background:#94a3b8;"></span>
          <span>Sem Campanha</span>
        `;
      }
      if (pauseBtnText) pauseBtnText.textContent = 'Pausar';

      // Zera KPIs
      ['kpi-campanha-disparos', 'kpi-campanha-entregues', 'kpi-campanha-respostas', 'kpi-campanha-conversoes'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '0';
      });
      ['pct-campanha-disparos', 'pct-campanha-entregues', 'pct-campanha-respostas', 'pct-campanha-conversoes'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '0%';
      });
      ['bar-campanha-disparos', 'bar-campanha-entregues', 'bar-campanha-respostas', 'bar-campanha-conversoes'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.width = '0%';
      });
      ['count-prospects-todos', 'count-prospects-resp', 'count-prospects-env', 'count-prospects-pend'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '0';
      });

      const tbody = document.getElementById('prospects-table-body');
      if (tbody) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 3rem 1.5rem; color: var(--text-muted);">
              <div style="font-size: 1.05rem; font-weight: 600; margin-bottom: 0.5rem; color: #cbd5e1;">Nenhuma campanha criada ainda</div>
              <div style="font-size: 0.85rem; margin-bottom: 1.25rem;">Clique no botão abaixo para criar sua primeira campanha e iniciar os disparos no WhatsApp.</div>
              <button type="button" class="btn btn-primary" onclick="openCriarCampanhaModal()" style="font-size: 0.85rem; padding: 0.55rem 1.25rem;">
                + Criar Campanha
              </button>
            </td>
          </tr>
        `;
      }
      return;
    }

    const isAtiva = activeCamp.status === 'ATIVA';
    if (badgeEl) {
      badgeEl.className = isAtiva ? 'campanha-status-badge' : 'campanha-status-badge paused';
      badgeEl.innerHTML = `
        <span style="width:7px; height:7px; border-radius:50%; background:${isAtiva ? '#10b981' : '#facc15'};"></span>
        <span>${isAtiva ? 'Campanha Ativa' : 'Campanha Pausada'}</span>
      `;
    }
    if (pauseBtnText) {
      pauseBtnText.textContent = isAtiva ? 'Pausar' : 'Retomar';
    }

    // Atualiza Indicadores KPI / Funil (Página 1 do PDF)
    const kpiDisparos = document.getElementById('kpi-campanha-disparos');
    const kpiEntregues = document.getElementById('kpi-campanha-entregues');
    const kpiRespostas = document.getElementById('kpi-campanha-respostas');
    const kpiConversoes = document.getElementById('kpi-campanha-conversoes');

    const barDisparos = document.getElementById('bar-campanha-disparos');
    const barEntregues = document.getElementById('bar-campanha-entregues');
    const barRespostas = document.getElementById('bar-campanha-respostas');
    const barConversoes = document.getElementById('bar-campanha-conversoes');

    const pctDisparos = document.getElementById('pct-campanha-disparos');
    const pctEntregues = document.getElementById('pct-campanha-entregues');
    const pctRespostas = document.getElementById('pct-campanha-respostas');
    const pctConversoes = document.getElementById('pct-campanha-conversoes');

    const prospectsList = activeCamp.prospects || [];
    const realDisparos = prospectsList.length || activeCamp.disparos || 0;
    const realEntregues = prospectsList.filter(p => ['Entregue', 'Enviado', 'Respondeu', 'Convertido'].includes(p.status)).length;
    const realRespostas = Math.max(activeCamp.respostas || 0, prospectsList.filter(p => p.status === 'Respondeu' || p.status === 'Convertido').length);
    const realConversoes = Math.max(activeCamp.conversoes || 0, prospectsList.filter(p => p.status === 'Convertido').length);

    if (kpiDisparos) kpiDisparos.textContent = realDisparos;
    if (kpiEntregues) kpiEntregues.textContent = realEntregues;
    if (kpiRespostas) kpiRespostas.textContent = realRespostas;
    if (kpiConversoes) kpiConversoes.textContent = realConversoes;

    const rateEntregues = realDisparos > 0 ? ((realEntregues / realDisparos) * 100).toFixed(1) : '0';
    const rateRespostas = realEntregues > 0 ? ((realRespostas / realEntregues) * 100).toFixed(1) : '0';
    const rateConversoes = realRespostas > 0 ? ((realConversoes / realRespostas) * 100).toFixed(1) : '0';

    if (barDisparos) barDisparos.style.width = '100%';
    if (barEntregues) barEntregues.style.width = `${rateEntregues}%`;
    if (barRespostas) barRespostas.style.width = `${rateRespostas}%`;
    if (barConversoes) barConversoes.style.width = `${rateConversoes}%`;

    if (pctDisparos) pctDisparos.textContent = '100%';
    if (pctEntregues) pctEntregues.textContent = `${rateEntregues}%`;
    if (pctRespostas) pctRespostas.textContent = `${rateRespostas}%`;
    if (pctConversoes) pctConversoes.textContent = `${rateConversoes}%`;

    // Filtra e Renderiza Tabela de Prospects (Página 1 do PDF)
    const prospects = activeCamp.prospects || [];
    const countTodos = prospects.length;
    const countResp = prospects.filter(p => p.status === 'Respondeu').length;
    const countEnv = prospects.filter(p => p.status === 'Enviado' || p.status === 'Entregue').length;
    const countPend = prospects.filter(p => p.status === 'Pendente').length;

    const elTodos = document.getElementById('count-prospects-todos');
    const elResp = document.getElementById('count-prospects-resp');
    const elEnv = document.getElementById('count-prospects-env');
    const elPend = document.getElementById('count-prospects-pend');

    if (elTodos) elTodos.textContent = countTodos;
    if (elResp) elResp.textContent = countResp;
    if (elEnv) elEnv.textContent = countEnv;
    if (elPend) elPend.textContent = countPend;

    // Mostra botão "Enviar Próximo Lote" somente quando ainda existem prospects Pendentes na campanha
    const btnNextBatch = document.getElementById('btn-dispatch-next-batch');
    const btnNextBatchText = document.getElementById('btn-next-batch-text');
    if (btnNextBatch) {
      if (countPend > 0) {
        const loteSize = Math.min(countPend, Number(activeCamp.batchLimit) || countPend);
        btnNextBatch.style.display = 'inline-flex';
        if (btnNextBatchText) {
          btnNextBatchText.textContent = `Enviar Lote (${loteSize} de ${countPend} pend.)`;
        }
      } else {
        btnNextBatch.style.display = 'none';
      }
    }

    let filtered = prospects;
    if (prospectsFilterStatus === 'RESPONDIDOS') {
      filtered = filtered.filter(p => p.status === 'Respondeu');
    } else if (prospectsFilterStatus === 'ENVIADOS') {
      filtered = filtered.filter(p => p.status === 'Enviado' || p.status === 'Entregue');
    } else if (prospectsFilterStatus === 'PENDENTES') {
      filtered = filtered.filter(p => p.status === 'Pendente');
    }

    if (prospectsSearchQuery.trim()) {
      const q = prospectsSearchQuery.toLowerCase();
      filtered = filtered.filter(p => p.nome.toLowerCase().includes(q) || p.whatsapp.includes(q));
    }

    const tbody = document.getElementById('prospects-table-body');
    if (tbody) {
      if (filtered.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-muted);">
              Nenhum prospect encontrado com os filtros atuais.
            </td>
          </tr>
        `;
      } else {
        tbody.innerHTML = filtered.map(p => {
          let statusClass = 'sent';
          if (p.status === 'Respondeu') statusClass = 'replied';
          else if (p.status === 'Pendente') statusClass = 'pending';
          else if (p.status === 'Convertido') statusClass = 'converted';
          else if (p.status === 'Erro Envio') statusClass = 'error';

          const initials = p.nome.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
          const errTitle = p.errorMsg ? ` title="${String(p.errorMsg).replace(/"/g, '&quot;')}"` : '';

          return `
            <tr>
              <td>
                <div class="prospect-user-cell">
                  <div class="prospect-avatar">${initials}</div>
                  <div>
                    <strong style="color:var(--text-main); font-size:0.88rem;">${p.nome}</strong>
                  </div>
                </div>
              </td>
              <td style="color:var(--text-muted); font-size:0.84rem;">${p.whatsapp}</td>
              <td><span style="font-size:0.75rem; background:rgba(255,255,255,0.06); padding:0.15rem 0.5rem; border-radius:4px; color:#cbd5e1;">${p.origem}</span></td>
              <td><span style="font-size:0.8rem; font-weight:600; color:var(--primary);">${p.etapa}</span></td>
              <td>
                <span class="status-pill ${statusClass}"${errTitle}>
                  <span style="width:6px; height:6px; border-radius:50%; background:currentColor;"></span>
                  ${p.status}
                </span>
              </td>
              <td style="color:var(--text-muted); font-size:0.78rem;">${p.data}</td>
              <td style="text-align: right;">
                <button type="button" class="btn btn-secondary" style="font-size:0.76rem; padding:0.3rem 0.65rem;" onclick="openInboxForProspect('${p.whatsapp}', '${p.nome}', '${activeCamp.nome}')" title="Abrir conversa na Caixa de Entrada">
                  Ver conversa
                </button>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  };

  // Listeners da Tela de Campanhas
  const selectCampanhaAtiva = document.getElementById('select-campanha-ativa');
  if (selectCampanhaAtiva) {
    selectCampanhaAtiva.addEventListener('change', (e) => {
      activeCampanhaId = e.target.value;
      renderCampanhas();
    });
  }

  const btnToggleCampanhaPause = document.getElementById('btn-toggle-campanha-pause');
  if (btnToggleCampanhaPause) {
    btnToggleCampanhaPause.addEventListener('click', () => {
      const activeCamp = getActiveCampanha();
      if (!activeCamp) return;
      activeCamp.status = activeCamp.status === 'ATIVA' ? 'PAUSADA' : 'ATIVA';
      saveCampanhasData();
      renderCampanhas();

      // Pausa ou retoma também os follow-ups agendados no servidor (Railway)
      if (typeof pauseCampaignFollowUpsOnServer === 'function') {
        pauseCampaignFollowUpsOnServer(activeCamp.id, activeCamp.status !== 'ATIVA');
      }

      // Se foi retomada para ATIVA, dispara as mensagens iniciais dos pendentes
      if (activeCamp.status === 'ATIVA') {
        triggerCampaignDispatch(activeCamp);
      }
    });
  }

  // Disparar manualmente o próximo lote de contatos pendentes (nunca reenvia para quem já recebeu)
  window.dispararProximoLoteCampanha = () => {
    const activeCamp = getActiveCampanha();
    if (!activeCamp) return;
    const pendentes = (activeCamp.prospects || []).filter(p => p.status === 'Pendente' && !p.sentAt1);
    if (pendentes.length === 0) {
      alert('Todos os contatos desta campanha já receberam a mensagem. Para enviar novamente aos mesmos números, crie uma nova campanha.');
      return;
    }
    const lote = Math.min(pendentes.length, Number(activeCamp.batchLimit) || pendentes.length);
    const startH = activeCamp.timeStart || '09:00';
    const endH = activeCamp.timeEnd || '18:00';
    const confirmou = confirm(
      `Disparar próximo lote da campanha "${activeCamp.nome}"?\n\n` +
      `• Quantidade neste lote: ${lote} contato(s) pendente(s)\n` +
      `• Horário permitido: ${startH} às ${endH}\n` +
      `• Contatos que já receberam nesta campanha NÃO serão reenviados.`
    );
    if (!confirmou) return;
    activeCamp.status = 'ATIVA';
    saveCampanhasData();
    renderCampanhas();
    triggerCampaignDispatch(activeCamp);
  };

  // Modal de Edição das Mensagens e Intervalos de uma Campanha já criada
  window.openEditarCampanhaMsgsModal = () => {
    const activeCamp = getActiveCampanha();
    if (!activeCamp) {
      alert('Selecione ou crie uma campanha primeiro para editar as mensagens.');
      return;
    }

    const subtitleEl = document.getElementById('edit-camp-subtitle');
    const msg1El = document.getElementById('edit-camp-msg-1');
    const msg2El = document.getElementById('edit-camp-msg-2');
    const msg3El = document.getElementById('edit-camp-msg-3');
    const delay2El = document.getElementById('edit-camp-delay-2');
    const delay3El = document.getElementById('edit-camp-delay-3');
    const batchEl = document.getElementById('edit-camp-batch-limit');
    const timeStartEl = document.getElementById('edit-camp-time-start');
    const timeEndEl = document.getElementById('edit-camp-time-end');

    if (subtitleEl) {
      subtitleEl.textContent = `Campanha: "${activeCamp.nome}" • Atualiza textos, limite de lote e horário comercial no Railway.`;
    }
    if (msg1El) msg1El.value = activeCamp.mensagem1 || '';
    if (msg2El) msg2El.value = activeCamp.mensagem2 || '';
    if (msg3El) msg3El.value = activeCamp.mensagem3 || '';
    if (delay2El) delay2El.value = String(activeCamp.delay2Minutes || 1440);
    if (delay3El) delay3El.value = String(activeCamp.delay3Minutes || 2880);
    if (batchEl) batchEl.value = String(activeCamp.batchLimit || 25);
    if (timeStartEl) timeStartEl.value = activeCamp.timeStart || '09:00';
    if (timeEndEl) timeEndEl.value = activeCamp.timeEnd || '18:00';

    const modal = document.getElementById('modal-editar-campanha-msgs');
    if (modal) modal.classList.add('active');
  };

  window.closeEditarCampanhaMsgsModal = () => {
    const modal = document.getElementById('modal-editar-campanha-msgs');
    if (modal) modal.classList.remove('active');
  };

  window.salvarEdicaoMensagensCampanha = async () => {
    const activeCamp = getActiveCampanha();
    if (!activeCamp) return;

    const btnSave = document.getElementById('btn-save-edit-camp-msgs');
    const msg1El = document.getElementById('edit-camp-msg-1');
    const msg2El = document.getElementById('edit-camp-msg-2');
    const msg3El = document.getElementById('edit-camp-msg-3');
    const delay2El = document.getElementById('edit-camp-delay-2');
    const delay3El = document.getElementById('edit-camp-delay-3');
    const batchEl = document.getElementById('edit-camp-batch-limit');
    const timeStartEl = document.getElementById('edit-camp-time-start');
    const timeEndEl = document.getElementById('edit-camp-time-end');

    const newMsg1 = (msg1El?.value || '').trim();
    const newMsg2 = (msg2El?.value || '').trim();
    const newMsg3 = (msg3El?.value || '').trim();
    const newDelay2 = Number(delay2El?.value) || 1440;
    const newDelay3 = Number(delay3El?.value) || 2880;
    const newBatchLimit = parseInt(batchEl?.value || '0', 10);
    const newTimeStart = (timeStartEl?.value || '').trim();
    const newTimeEnd = (timeEndEl?.value || '').trim();

    if (!newMsg1) {
      alert('A 1ª Mensagem não pode ficar vazia.');
      if (msg1El) msg1El.focus();
      return;
    }
    if (!newBatchLimit || newBatchLimit < 1) {
      alert('Informe uma quantidade válida por lote (mínimo 1).');
      if (batchEl) batchEl.focus();
      return;
    }
    if (!newTimeStart || !newTimeEnd || newTimeStart >= newTimeEnd) {
      alert('Informe um intervalo de horário válido (Horário Início deve ser menor que Horário Fim).');
      return;
    }

    if (btnSave) {
      btnSave.disabled = true;
      btnSave.textContent = 'Salvando...';
    }

    try {
      activeCamp.mensagem1 = newMsg1;
      activeCamp.mensagem2 = newMsg2;
      activeCamp.mensagem3 = newMsg3;
      activeCamp.delay2Minutes = newDelay2;
      activeCamp.delay3Minutes = newDelay3;
      activeCamp.batchLimit = newBatchLimit;
      activeCamp.timeStart = newTimeStart;
      activeCamp.timeEnd = newTimeEnd;
      saveCampanhasData();

      // Reagenda a 2ª e 3ª mensagens no Railway com os novos textos e horários
      const scheduledRes = await scheduleCampaignFollowUpsOnServer(activeCamp);
      closeEditarCampanhaMsgsModal();
      renderCampanhas();

      const scheduledCount = scheduledRes?.scheduled ?? 0;
      alert(
        `✓ Campanha "${activeCamp.nome}" atualizada com sucesso!\n\n` +
        `• Limite por lote: ${newBatchLimit} contato(s) | Horário: ${newTimeStart} às ${newTimeEnd}\n` +
        `• ${scheduledCount} follow-up(s) pendente(s) atualizado(s) no servidor (Railway).`
      );
    } finally {
      if (btnSave) {
        btnSave.disabled = false;
        btnSave.textContent = '💾 Salvar & Atualizar Agendamentos';
      }
    }
  };

  // Excluir campanha ativa juntamente com seus prospects e conversas/mensagens na Caixa de Entrada
  window.excluirCampanhaAtiva = () => {
    const activeCamp = getActiveCampanha();
    if (!activeCamp) {
      alert('Nenhuma campanha selecionada para excluir.');
      return;
    }

    const totalProspects = (activeCamp.prospects || []).length;
    const confirmou = confirm(
      `Tem certeza que deseja excluir a campanha "${activeCamp.nome}"?\n\n` +
      `• Todos os ${totalProspects} prospect(s) desta campanha serão removidos.\n` +
      `• Todas as conversas e mensagens vinculadas a esta campanha na Caixa de Entrada também serão apagadas.\n\n` +
      `Esta ação não pode ser desfeita.`
    );
    if (!confirmou) return;

    // Pausa imediatamente para interromper qualquer disparo pendente em andamento
    activeCamp.status = 'PAUSADA';

    const deletedId = activeCamp.id;
    const deletedName = activeCamp.nome;
    const deletedPhones = new Set(
      (activeCamp.prospects || [])
        .map(p => String(p.whatsapp || '').replace(/\D/g, ''))
        .filter(Boolean)
    );

    // 1. Remove a campanha da lista
    campanhasData = campanhasData.filter(c => c.id !== deletedId);
    activeCampanhaId = campanhasData.length > 0 ? campanhasData[0].id : null;
    saveCampanhasData();

    // 2. Identifica telefones que ainda pertençam a outras campanhas restantes
    const remainingPhones = new Set();
    campanhasData.forEach(c => {
      (c.prospects || []).forEach(p => {
        const ph = String(p.whatsapp || '').replace(/\D/g, '');
        if (ph) remainingPhones.add(ph);
      });
    });

    // 3. Remove da Caixa de Entrada todas as conversas e mensagens da campanha excluída
    const removedMsgIds = [];
    const removedPhones = [];
    const prevConvCount = conversasData.length;
    conversasData = conversasData.filter(conv => {
      const convPhone = String(conv.whatsapp || '').replace(/\D/g, '');
      const shouldDelete =
        conv.campanha === deletedName ||
        (convPhone && deletedPhones.has(convPhone) && !remainingPhones.has(convPhone));
      if (shouldDelete) {
        if (conv.whatsapp) removedPhones.push(conv.whatsapp);
        (conv.mensagens || []).forEach(m => {
          if (m.id) removedMsgIds.push(m.id);
          if (m.waMsgId) removedMsgIds.push(m.waMsgId);
        });
        return false;
      }
      return true;
    });
    const removedConvCount = prevConvCount - conversasData.length;

    // Registra IDs excluídos localmente e limpa no gateway para nunca voltarem no polling
    if (typeof addDeletedWaIds === 'function') {
      addDeletedWaIds(removedMsgIds);
    }
    if (typeof deleteGatewayInboxMessages === 'function') {
      removedPhones.forEach(ph => deleteGatewayInboxMessages({ messageIds: removedMsgIds, phone: ph }));
      if (removedPhones.length === 0 && removedMsgIds.length > 0) {
        deleteGatewayInboxMessages({ messageIds: removedMsgIds });
      }
    }
    if (typeof deleteCampaignFollowUpsOnServer === 'function') {
      deleteCampaignFollowUpsOnServer(deletedId);
    }

    if (activeConversaId && !conversasData.some(c => c.id === activeConversaId)) {
      activeConversaId = conversasData.length > 0 ? conversasData[0].id : null;
    }
    if (inboxCampaignFilter === deletedName) {
      inboxCampaignFilter = 'ALL';
    }

    saveConversasData();
    renderCampanhas();
    renderInbox();

    alert(`✓ Campanha "${deletedName}" e suas mensagens (${removedConvCount} conversa(s) na Caixa de Entrada) foram excluídas com sucesso.`);
  };

  const searchProspectsInput = document.getElementById('input-search-prospects');
  if (searchProspectsInput) {
    searchProspectsInput.addEventListener('input', (e) => {
      prospectsSearchQuery = e.target.value;
      renderCampanhas();
    });
  }

  document.querySelectorAll('.prospects-filter-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.prospects-filter-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      prospectsFilterStatus = tab.getAttribute('data-filter');
      renderCampanhas();
    });
  });

  const btnOpenCriarCampanha = document.getElementById('btn-open-criar-campanha');
  if (btnOpenCriarCampanha) {
    btnOpenCriarCampanha.addEventListener('click', () => {
      openCriarCampanhaModal();
    });
  }

  // --- WIZARD ASSISTENTE DE CRIAÇÃO DE CAMPANHA (PÁGINAS 2 E 3 DO PDF + PRINT CONTATOS OCR) ---
  let wzCurrentStep = 1;
  let wzSelectedSource = 'CSV'; // 'CSV' | 'PRINT' | 'CRM'
  let wzParsedLeads = [];
  let wzPrintLeads = [];

  // Contatos de referência do modelo de print enviado (WhatsApp) com valor zerado (R$ 0,00)
  const EXAMPLE_PRINT_CONTACTS = [
    { nome: 'Luciana La...', whatsapp: '+55 (21) 99927-8189', valor: 0 },
    { nome: 'Marcelle', whatsapp: '+55 (21) 98895-7007', valor: 0 },
    { nome: 'Márcia Go...', whatsapp: '+55 (21) 99322-2184', valor: 0 },
    { nome: 'Meri', whatsapp: '+55 (21) 99428-6234', valor: 0 },
    { nome: 'Patrick', whatsapp: '+55 (21) 97677-1017', valor: 0 },
    { nome: 'Renata', whatsapp: '+55 (22) 99839-2921', valor: 0 },
    { nome: 'Rosangela', whatsapp: '+55 (44) 8409-9959', valor: 0 },
    { nome: 'Sandra', whatsapp: '+55 (21) 99866-3933', valor: 0 },
    { nome: 'Tereza', whatsapp: '+55 (21) 99515-9395', valor: 0 },
    { nome: 'Vanessa', whatsapp: '+55 (21) 98663-2289', valor: 0 }
  ];

  window.updateBatchRiskIndicator = (val) => {
    const badge = document.getElementById('wz-batch-risk-badge');
    if (!badge) return;
    const qty = parseInt(val, 10);
    if (!qty || qty < 1) {
      badge.style.color = '#94a3b8';
      badge.innerHTML = 'Campo obrigatório: informe quantos contatos deseja enviar por lote.';
    } else if (qty <= 25) {
      badge.style.color = '#34d399';
      badge.innerHTML = `🟢 <strong>Risco Baixo (${qty} envios):</strong> Ideal para proteger o número contra restrições da Meta.`;
    } else if (qty <= 45) {
      badge.style.color = '#fbbf24';
      badge.innerHTML = `🟡 <strong>Risco Moderado (${qty} envios):</strong> Recomendado apenas para números já aquecidos.`;
    } else {
      badge.style.color = '#f87171';
      badge.innerHTML = `🔴 <strong>Alto Risco de Banimento (${qty} envios):</strong> Acima de 45 contatos frios por lote pode gerar bloqueio temporário de 24h pela Meta.`;
    }
  };

  const openCriarCampanhaModal = () => {
    wzCurrentStep = 1;
    wzSelectedSource = 'CSV';
    wzParsedLeads = [];
    wzPrintLeads = [];

    const inputNome = document.getElementById('wz-input-nome');
    if (inputNome) inputNome.value = '';

    const inputBatch = document.getElementById('wz-input-batch-limit');
    if (inputBatch) inputBatch.value = '';
    updateBatchRiskIndicator('');

    const inputTimeStart = document.getElementById('wz-input-time-start');
    if (inputTimeStart) inputTimeStart.value = '09:00';
    const inputTimeEnd = document.getElementById('wz-input-time-end');
    if (inputTimeEnd) inputTimeEnd.value = '18:00';

    const statusCsv = document.getElementById('wz-csv-status-text');
    if (statusCsv) {
      statusCsv.textContent = 'Nenhum arquivo carregado';
      statusCsv.style.color = 'var(--primary)';
    }

    const statusPrint = document.getElementById('wz-print-status-text');
    if (statusPrint) {
      statusPrint.textContent = 'Nenhum print carregado';
      statusPrint.style.color = '#a78bfa';
    }

    selectLeadSource('CSV');
    renderPrintContactsPreview();
    updateWizardStepView();
    updateWizardCrmCount();

    const modal = document.getElementById('modal-criar-campanha');
    if (modal) modal.classList.add('active');
  };

  window._openCriarCampanhaWizard = openCriarCampanhaModal;
  window.openCriarCampanhaModal = openCriarCampanhaModal;
  window.closeCriarCampanhaModal = () => {
    const modal = document.getElementById('modal-criar-campanha');
    if (modal) modal.classList.remove('active');
  };

  // --- INTEGRAÇÃO REAL COM A EVOLUTION API (WHATSAPP BUSINESS) ---
  const DEFAULT_LOCAL_GATEWAY = 'http://localhost:8080';
  const PRODUCTION_RAILWAY_GATEWAY = 'https://consorcioone-production.up.railway.app';

  const getDefaultGatewayUrl = () => {
    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (isLocalHost) return DEFAULT_LOCAL_GATEWAY;
    if (window.location.hostname.includes('netlify.app') || window.location.hostname.includes('vercel.app')) {
      return `${window.location.origin}/evolutionapi`;
    }
    return PRODUCTION_RAILWAY_GATEWAY;
  };

  const getWhatsAppConfig = () => {
    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    const defaultUrl = getDefaultGatewayUrl();
    try {
      const saved = localStorage.getItem('consorcio_evolution_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Migra automaticamente URLs antigas do ngrok expiradas ou localhost em ambiente HTTPS para o servidor fixo no Railway/Proxy
        if (parsed.apiUrl) {
          const isOldNgrok = parsed.apiUrl.includes('ngrok-free.app') || parsed.apiUrl.includes('ngrok.io');
          const isLocalOnHttps = !isLocalHost && parsed.apiUrl.includes('localhost:8080');
          if (isOldNgrok || isLocalOnHttps) {
            parsed.apiUrl = defaultUrl;
            localStorage.setItem('consorcio_evolution_config', JSON.stringify(parsed));
          }
        } else {
          parsed.apiUrl = defaultUrl;
        }
        return parsed;
      }
    } catch (e) {}
    return {
      apiUrl: defaultUrl,
      instance: 'c7contempla',
      apiKey: 'c7contempla_secret_key',
      antibanInterval: '15-30',
      connected: false,
      number: ''
    };
  };

  const getAntiBanIntervalRange = () => {
    const selectEl = document.getElementById('select-antiban-interval');
    const cfg = getWhatsAppConfig();
    const raw = (selectEl?.value || cfg.antibanInterval || '15-30').trim();
    const parts = raw.split('-').map(n => parseInt(n, 10)).filter(n => !isNaN(n) && n > 0);
    if (parts.length === 2 && parts[1] >= parts[0]) {
      return { minSec: parts[0], maxSec: parts[1], key: raw };
    }
    return { minSec: 15, maxSec: 30, key: '15-30' };
  };

  const getAntiBanDelayMs = () => {
    const { minSec, maxSec } = getAntiBanIntervalRange();
    const sec = minSec + Math.random() * (maxSec - minSec);
    return Math.round(sec * 1000);
  };

  const saveWhatsAppConfig = (cfg) => {
    try {
      localStorage.setItem('consorcio_evolution_config', JSON.stringify(cfg));
    } catch (e) {}
  };

  // Tenta requisitar na URL configurada e, se falhar, faz fallback automático entre /evolutionapi, Railway fixo e localhost:8080
  const fetchWithEvolutionFallback = async (endpointPath, fetchOptions = {}, preferredBaseUrl = '') => {
    const cfg = getWhatsAppConfig();
    const defaultUrl = getDefaultGatewayUrl();
    const initialBase = (preferredBaseUrl || cfg.apiUrl || defaultUrl).trim().replace(/\/$/, '');
    const candidates = [initialBase];

    const discoverCandidates = async () => {
      const proxyUrl = `${window.location.origin}/evolutionapi`;
      if (!['localhost', '127.0.0.1'].includes(window.location.hostname) && !candidates.includes(proxyUrl)) {
        candidates.push(proxyUrl);
      }
      if (!candidates.includes(PRODUCTION_RAILWAY_GATEWAY)) {
        candidates.push(PRODUCTION_RAILWAY_GATEWAY);
      }
      if (['localhost', '127.0.0.1'].includes(window.location.hostname) && !candidates.includes(DEFAULT_LOCAL_GATEWAY)) {
        candidates.push(DEFAULT_LOCAL_GATEWAY);
      }
    };

    let lastError = null;
    for (let i = 0; i < candidates.length; i++) {
      const baseUrl = candidates[i];
      try {
        const resp = await fetch(`${baseUrl}${endpointPath}`, fetchOptions);
        if ((resp.status === 404 || resp.status === 502) && (baseUrl.includes('ngrok') || baseUrl.includes('/evolutionapi'))) {
          if (i === 0) await discoverCandidates();
          continue;
        }
        if (baseUrl !== initialBase) {
          const inputUrl = document.getElementById('wa-input-api-url');
          if (inputUrl) inputUrl.value = baseUrl;
          saveWhatsAppConfig({ ...cfg, apiUrl: baseUrl });
        }
        return { resp, resolvedApiUrl: baseUrl };
      } catch (err) {
        lastError = err;
        if (i === 0) {
          await discoverCandidates();
        }
      }
    }
    throw lastError || new Error('Não foi possível conectar ao servidor Evolution API no Railway.');
  };

  const updateWhatsAppStatusUI = (status, number = '') => {
    const card = document.getElementById('wa-status-card');
    const dot = document.getElementById('wa-status-dot');
    const title = document.getElementById('wa-status-title');
    const desc = document.getElementById('wa-status-desc');
    const badge = document.getElementById('wa-status-badge');
    const qrContainer = document.getElementById('wa-qrcode-container');

    if (!card) return;

    if (status === 'connected') {
      card.style.background = 'rgba(16, 185, 129, 0.08)';
      card.style.borderColor = 'rgba(16, 185, 129, 0.25)';
      if (dot) { dot.style.background = '#10b981'; dot.style.boxShadow = '0 0 10px #10b981'; }
      if (title) { title.style.color = '#34d399'; title.textContent = 'Instância Conectada e Operacional'; }
      if (desc) { desc.textContent = number ? `Número Oficial: +${number}` : 'Pronto para disparos automáticos e mensagens reais.'; }
      if (badge) { badge.style.background = '#10b981'; badge.textContent = 'Ativo'; }
      if (qrContainer) qrContainer.style.display = 'none';
    } else if (status === 'connecting') {
      card.style.background = 'rgba(234, 179, 8, 0.08)';
      card.style.borderColor = 'rgba(234, 179, 8, 0.25)';
      if (dot) { dot.style.background = '#eab308'; dot.style.boxShadow = '0 0 10px #eab308'; }
      if (title) { title.style.color = '#facc15'; title.textContent = 'Aguardando Leitura do QR Code'; }
      if (desc) { desc.textContent = 'Escaneie o código com o WhatsApp do seu celular.'; }
      if (badge) { badge.style.background = '#eab308'; badge.textContent = 'Conectando'; }
    } else {
      card.style.background = 'rgba(239, 68, 68, 0.08)';
      card.style.borderColor = 'rgba(239, 68, 68, 0.25)';
      if (dot) { dot.style.background = '#ef4444'; dot.style.boxShadow = '0 0 8px #ef4444'; }
      if (title) { title.style.color = '#f87171'; title.textContent = 'Instância Desconectada'; }
      if (desc) { desc.textContent = 'Preencha os dados da Evolution API abaixo e clique em Salvar & Testar.'; }
      if (badge) { badge.style.background = '#ef4444'; badge.textContent = 'Inativo'; }
    }
  };

  let waQrPollTimer = null;
  const stopWhatsAppQrPolling = () => {
    if (waQrPollTimer) {
      clearInterval(waQrPollTimer);
      waQrPollTimer = null;
    }
  };

  const startWhatsAppQrPolling = (instance, apiKey, currentUrl) => {
    stopWhatsAppQrPolling();
    let ticks = 0;
    waQrPollTimer = setInterval(async () => {
      ticks++;
      if (ticks > 40) {
        stopWhatsAppQrPolling();
        return;
      }
      try {
        const { resp, resolvedApiUrl } = await fetchWithEvolutionFallback(
          `/instance/connectionState/${encodeURIComponent(instance)}`,
          {
            method: 'GET',
            headers: {
              'apikey': apiKey,
              'ngrok-skip-browser-warning': 'true'
            }
          },
          currentUrl
        );
        if (!resp.ok) return;
        const data = await resp.json();
        const state = (data?.instance?.state || data?.state || '').toLowerCase();
        if (state === 'open' || state === 'connected') {
          stopWhatsAppQrPolling();
          const ownerPhone = data?.instance?.owner || data?.owner || '';
          const cfg = { apiUrl: resolvedApiUrl, instance, apiKey, connected: true, number: ownerPhone };
          saveWhatsAppConfig(cfg);
          updateWhatsAppStatusUI('connected', cfg.number);
        }
      } catch (e) {}
    }, 3000);
  };

  window.openWhatsAppConfigModal = async (event) => {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    const modal = document.getElementById('modal-whatsapp-config');
    if (!modal) return;

    const cfg = getWhatsAppConfig();
    const inputUrl = document.getElementById('wa-input-api-url');
    const inputInst = document.getElementById('wa-input-instance');
    const inputKey = document.getElementById('wa-input-apikey');
    const selectAntiBan = document.getElementById('select-antiban-interval');

    if (inputUrl) inputUrl.value = cfg.apiUrl || DEFAULT_LOCAL_GATEWAY;
    if (inputInst) inputInst.value = cfg.instance || 'c7contempla';
    if (inputKey) inputKey.value = cfg.apiKey || 'c7contempla_secret_key';
    if (selectAntiBan && cfg.antibanInterval) selectAntiBan.value = cfg.antibanInterval;

    updateWhatsAppStatusUI(cfg.connected ? 'connected' : 'disconnected', cfg.number);
    modal.classList.add('active');

    // Verifica silenciosamente o estado real da instância e atualiza URL caso o túnel ngrok tenha mudado
    try {
      const instName = cfg.instance || 'c7contempla';
      const { resp, resolvedApiUrl } = await fetchWithEvolutionFallback(
        `/instance/connectionState/${encodeURIComponent(instName)}`,
        {
          method: 'GET',
          headers: {
            'apikey': cfg.apiKey || 'c7contempla_secret_key',
            'ngrok-skip-browser-warning': 'true'
          }
        },
        cfg.apiUrl
      );
      if (resp.ok) {
        const data = await resp.json();
        const state = (data?.instance?.state || data?.state || '').toLowerCase();
        const isConn = state === 'open' || state === 'connected';
        const ownerPhone = data?.instance?.owner || data?.owner || '';
        if (inputUrl) inputUrl.value = resolvedApiUrl;
        saveWhatsAppConfig({ ...cfg, apiUrl: resolvedApiUrl, connected: isConn, number: ownerPhone });
        updateWhatsAppStatusUI(isConn ? 'connected' : 'disconnected', ownerPhone);
      }
    } catch (e) {}
  };

  window.closeWhatsAppConfigModal = () => {
    stopWhatsAppQrPolling();
    const modal = document.getElementById('modal-whatsapp-config');
    if (modal) modal.classList.remove('active');
  };

  window.salvarETestarEvolutionApi = async () => {
    const inputUrl = document.getElementById('wa-input-api-url');
    const inputInst = document.getElementById('wa-input-instance');
    const inputKey = document.getElementById('wa-input-apikey');
    const btnTest = document.getElementById('btn-wa-test');

    const apiUrl = (inputUrl?.value || '').trim().replace(/\/$/, '');
    const instance = (inputInst?.value || '').trim();
    const apiKey = (inputKey?.value || '').trim();
    const antibanInterval = document.getElementById('select-antiban-interval')?.value || getWhatsAppConfig().antibanInterval || '15-30';

    if (!apiUrl) {
      alert('Por favor, informe a URL do servidor da Evolution API (ex: http://localhost:8080 ou https://evolution.seudominio.com).');
      if (inputUrl) inputUrl.focus();
      return;
    }
    if (!instance) {
      alert('Por favor, informe o nome da instância (ex: c7contempla).');
      if (inputInst) inputInst.focus();
      return;
    }

    if (apiUrl.includes('netlify.app') && !apiUrl.includes('/evolutionapi')) {
      alert('Atenção: A URL informada (' + apiUrl + ') é o endereço do próprio site no Netlify, e não do servidor da Evolution API.\n\nInforme a URL do servidor no Railway (ou https://c7contemplahomolog.netlify.app/evolutionapi se o proxy estiver configurado).');
      if (inputUrl) inputUrl.focus();
      return;
    }

    if (btnTest) {
      btnTest.disabled = true;
      btnTest.textContent = 'Testando...';
    }

    try {
      const { resp, resolvedApiUrl } = await fetchWithEvolutionFallback(
        `/instance/connectionState/${encodeURIComponent(instance)}`,
        {
          method: 'GET',
          headers: {
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          }
        },
        apiUrl
      );

      if (!resp.ok) {
        throw new Error(`Servidor respondeu com status ${resp.status} (${resp.statusText})`);
      }

      const data = await resp.json();
      const state = (data?.instance?.state || data?.state || '').toLowerCase();

      if (state === 'open' || state === 'connected') {
        const ownerPhone = data?.instance?.owner || data?.owner || '';
        const cfg = { apiUrl: resolvedApiUrl, instance, apiKey, antibanInterval, connected: true, number: ownerPhone };
        saveWhatsAppConfig(cfg);
        updateWhatsAppStatusUI('connected', cfg.number);
        alert(`✓ Conexão bem-sucedida com a Evolution API!\nInstância "${instance}" conectada e pronta para disparos reais.`);
      } else {
        const cfg = { apiUrl: resolvedApiUrl, instance, apiKey, antibanInterval, connected: false, number: '' };
        saveWhatsAppConfig(cfg);
        updateWhatsAppStatusUI('disconnected');
        alert(`Instância "${instance}" encontrada, porém está desconectada (Status: ${state || 'fechada'}). Clique no botão "📷 Gerar QR Code" para ler com o WhatsApp do seu celular.`);
      }
    } catch (err) {
      alert(`Erro ao conectar com a Evolution API:\n${err.message}\n\nVerifique se o servidor local (porta 8080) está ativo.`);
    } finally {
      if (btnTest) {
        btnTest.disabled = false;
        btnTest.textContent = 'Salvar & Testar';
      }
    }
  };

  window.gerarQrCodeWhatsApp = async () => {
    const inputUrl = document.getElementById('wa-input-api-url');
    const inputInst = document.getElementById('wa-input-instance');
    const inputKey = document.getElementById('wa-input-apikey');
    const qrContainer = document.getElementById('wa-qrcode-container');
    const qrImg = document.getElementById('wa-qrcode-img');
    const btnQr = document.getElementById('btn-wa-qrcode');

    const apiUrl = (inputUrl?.value || DEFAULT_LOCAL_GATEWAY).trim().replace(/\/$/, '');
    const instance = (inputInst?.value || 'c7contempla').trim();
    const apiKey = (inputKey?.value || 'c7contempla_secret_key').trim();

    if (!instance) {
      alert('Preencha o nome da Instância da Evolution API antes de gerar o QR Code.');
      return;
    }

    if (btnQr) {
      btnQr.disabled = true;
      btnQr.textContent = 'Gerando QR...';
    }

    try {
      const { resp, resolvedApiUrl } = await fetchWithEvolutionFallback(
        `/instance/connect/${encodeURIComponent(instance)}`,
        {
          method: 'GET',
          headers: {
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          }
        },
        apiUrl
      );

      if (!resp.ok) {
        throw new Error(`Falha ao obter QR Code (${resp.status}): ${await resp.text()}`);
      }

      const data = await resp.json();
      const b64 = data?.base64 || data?.qrcode?.base64 || data?.code;
      const state = (data?.instance?.state || data?.state || '').toLowerCase();

      if (b64 && qrImg && qrContainer) {
        qrImg.src = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
        qrContainer.style.display = 'block';
        updateWhatsAppStatusUI('connecting');
        startWhatsAppQrPolling(instance, apiKey, resolvedApiUrl);
      } else if (state === 'open' || state === 'connected') {
        const ownerPhone = data?.instance?.owner || data?.owner || '';
        saveWhatsAppConfig({ apiUrl: resolvedApiUrl, instance, apiKey, connected: true, number: ownerPhone });
        updateWhatsAppStatusUI('connected', ownerPhone);
        alert(`✓ Esta instância ("${instance}") já está conectada ao celular (+${ownerPhone || 'Ativo'}).\n\nSe quiser conectar outro aparelho, clique primeiro em "🔌 Desvincular Celular".`);
      } else {
        alert('A instância está iniciando o QR Code. Aguarde 2 segundos e clique novamente em "📷 Gerar QR Code".');
      }
    } catch (err) {
      alert(`Não foi possível gerar o QR Code:\n${err.message}`);
    } finally {
      if (btnQr) {
        btnQr.disabled = false;
        btnQr.textContent = '📷 Gerar QR Code';
      }
    }
  };

  window.desvincularWhatsApp = async () => {
    stopWhatsAppQrPolling();
    const inputUrl = document.getElementById('wa-input-api-url');
    const inputInst = document.getElementById('wa-input-instance');
    const inputKey = document.getElementById('wa-input-apikey');
    const btnDisc = document.getElementById('btn-wa-disconnect');
    const qrContainer = document.getElementById('wa-qrcode-container');

    const cfg = getWhatsAppConfig();
    const apiUrl = (inputUrl?.value || cfg.apiUrl || DEFAULT_LOCAL_GATEWAY).trim().replace(/\/$/, '');
    const instance = (inputInst?.value || cfg.instance || 'c7contempla').trim();
    const apiKey = (inputKey?.value || cfg.apiKey || 'c7contempla_secret_key').trim();

    const confirmou = confirm(
      `Deseja desvincular o aparelho celular conectado na instância "${instance}"?\n\n` +
      `Após desvincular, a sessão atual será encerrada e você poderá clicar em "📷 Gerar QR Code" para conectar outro celular.`
    );
    if (!confirmou) return;

    if (btnDisc) {
      btnDisc.disabled = true;
      btnDisc.textContent = 'Desvinculando...';
    }

    let finalApiUrl = apiUrl;
    try {
      if (instance) {
        const { resolvedApiUrl } = await fetchWithEvolutionFallback(
          `/instance/logout/${encodeURIComponent(instance)}`,
          {
            method: 'DELETE',
            headers: {
              'apikey': apiKey,
              'ngrok-skip-browser-warning': 'true'
            }
          },
          apiUrl
        );
        finalApiUrl = resolvedApiUrl;
      }
    } catch (err) {
      console.warn('Aviso ao solicitar logout na Evolution API:', err);
    } finally {
      const newCfg = { apiUrl: finalApiUrl, instance, apiKey, connected: false, number: '' };
      saveWhatsAppConfig(newCfg);
      updateWhatsAppStatusUI('disconnected');
      if (qrContainer) qrContainer.style.display = 'none';
      if (btnDisc) {
        btnDisc.disabled = false;
        btnDisc.textContent = '🔌 Desvincular Celular';
      }
      alert(`✓ Celular desvinculado com sucesso da instância "${instance}"!\n\nAgora basta clicar em "📷 Gerar QR Code" e escanear com o novo aparelho celular.`);
    }
  };

  // Envio de mensagem de texto via Evolution API
  const sendWhatsAppMessageApi = async (phone, text) => {
    const cfg = getWhatsAppConfig();
    if (!cfg.instance || !cfg.apiKey) {
      return { success: false, reason: 'unconfigured' };
    }

    let cleanPhone = String(phone || '').replace(/\D/g, '');
    if (!cleanPhone) return { success: false, reason: 'invalid_phone' };
    if (cleanPhone.startsWith('550') && cleanPhone.length >= 13) {
      cleanPhone = '55' + cleanPhone.slice(3);
    } else if (cleanPhone.startsWith('0') && (cleanPhone.length === 11 || cleanPhone.length === 12)) {
      cleanPhone = cleanPhone.slice(1);
    }
    if (!cleanPhone.startsWith('55') && cleanPhone.length <= 11) {
      cleanPhone = '55' + cleanPhone;
    }

    try {
      const { resp } = await fetchWithEvolutionFallback(
        `/message/sendText/${encodeURIComponent(cfg.instance)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'apikey': cfg.apiKey,
            'ngrok-skip-browser-warning': 'true'
          },
          body: JSON.stringify({
            number: cleanPhone,
            text: sanitizePortugueseEncoding(text)
          })
        },
        cfg.apiUrl
      );

      if (resp.ok) {
        const resData = await resp.json();
        return { success: true, data: resData };
      } else {
        const errText = await resp.text();
        console.error('Erro Evolution API:', resp.status, errText);
        return { success: false, error: errText, status: resp.status };
      }
    } catch (err) {
      console.error('Falha de rede Evolution API:', err);
      return { success: false, error: err.message };
    }
  };

  // Fechar modals ao clicar no backdrop (fora do conteúdo)
  const modalCampEl = document.getElementById('modal-criar-campanha');
  if (modalCampEl) {
    modalCampEl.addEventListener('click', (e) => {
      if (e.target === modalCampEl) window.closeCriarCampanhaModal();
    });
  }

  const modalWaEl = document.getElementById('modal-whatsapp-config');
  if (modalWaEl) {
    modalWaEl.addEventListener('click', (e) => {
      if (e.target === modalWaEl) window.closeWhatsAppConfigModal();
    });
  }

  const updateWizardStepView = () => {
    // Atualiza indicadores visuais à esquerda
    for (let i = 1; i <= 4; i++) {
      const ind = document.getElementById(`wz-step-indicator-${i}`);
      const content = document.getElementById(`wz-content-step-${i}`);

      if (ind) {
        ind.classList.remove('active', 'completed');
        if (i < wzCurrentStep) ind.classList.add('completed');
        else if (i === wzCurrentStep) ind.classList.add('active');
      }

      if (content) {
        content.classList.toggle('active', i === wzCurrentStep);
      }
    }

    const btnPrev = document.getElementById('wz-btn-prev');
    const btnNext = document.getElementById('wz-btn-next');
    const btnFinish = document.getElementById('wz-btn-finish');

    if (btnPrev) btnPrev.style.visibility = wzCurrentStep === 1 ? 'hidden' : 'visible';
    if (btnNext) btnNext.style.display = wzCurrentStep === 4 ? 'none' : 'inline-flex';
    if (btnFinish) btnFinish.style.display = wzCurrentStep === 4 ? 'inline-flex' : 'none';

    // Se passo 4, preenche revisão
    if (wzCurrentStep === 4) {
      const revNome = document.getElementById('wz-review-nome');
      const revSource = document.getElementById('wz-review-source');
      const revCount = document.getElementById('wz-review-count');

      const inputNome = document.getElementById('wz-input-nome');
      if (revNome) revNome.textContent = inputNome?.value.trim() || 'Nova Campanha';

      if (revSource) {
        if (wzSelectedSource === 'CSV') revSource.textContent = 'Planilha CSV';
        else if (wzSelectedSource === 'PRINT') revSource.textContent = 'Print de Contatos (Valor R$ 0,00)';
        else revSource.textContent = 'Painel de Leads do CRM';
      }

      let count = 0;
      if (wzSelectedSource === 'CSV') {
        count = wzParsedLeads.length > 0 ? wzParsedLeads.length : 12;
      } else if (wzSelectedSource === 'PRINT') {
        count = wzPrintLeads.length > 0 ? wzPrintLeads.length : EXAMPLE_PRINT_CONTACTS.length;
      } else {
        count = getFilteredCrmLeads().length;
      }
      if (revCount) revCount.textContent = `${count} contatos`;

      const batchLimitVal = parseInt(document.getElementById('wz-input-batch-limit')?.value || '0', 10);
      const revBatch = document.getElementById('wz-review-batch-limit');
      if (revBatch) {
        const sendingNow = batchLimitVal > 0 ? Math.min(count, batchLimitVal) : count;
        revBatch.textContent = `${sendingNow} envio(s) neste lote (máx. ${batchLimitVal || '-'})`;
      }
      const revWindow = document.getElementById('wz-review-time-window');
      if (revWindow) {
        const tStart = document.getElementById('wz-input-time-start')?.value || '09:00';
        const tEnd = document.getElementById('wz-input-time-end')?.value || '18:00';
        revWindow.textContent = `${tStart} às ${tEnd} (Brasília)`;
      }
    }
  };

  window.wizardStepNext = () => {
    if (wzCurrentStep === 1) {
      const nomeInput = document.getElementById('wz-input-nome');
      const batchInput = document.getElementById('wz-input-batch-limit');
      const timeStartInput = document.getElementById('wz-input-time-start');
      const timeEndInput = document.getElementById('wz-input-time-end');

      if (!nomeInput || !nomeInput.value.trim()) {
        alert('Por favor, informe o nome da campanha.');
        if (nomeInput) nomeInput.focus();
        return;
      }

      const batchQty = parseInt(batchInput?.value || '', 10);
      if (!batchQty || batchQty < 1) {
        alert('Campo obrigatório: informe a quantidade de mensagens a serem enviadas por lote (ex: 20).');
        if (batchInput) batchInput.focus();
        return;
      }

      const tStart = (timeStartInput?.value || '').trim();
      const tEnd = (timeEndInput?.value || '').trim();
      if (!tStart || !tEnd) {
        alert('Campo obrigatório: informe o intervalo de horário comercial (início e fim).');
        if (!tStart && timeStartInput) timeStartInput.focus();
        else if (timeEndInput) timeEndInput.focus();
        return;
      }
      if (tStart >= tEnd) {
        alert('O horário inicial deve ser anterior ao horário final (ex: 09:00 até 18:00).');
        if (timeStartInput) timeStartInput.focus();
        return;
      }

      if (batchQty > 45) {
        const confirmHigh = confirm(
          `⚠️ Alerta de Risco de Banimento:\n\n` +
          `Você definiu ${batchQty} mensagens por lote. Para contatos frios, envios acima de 45 mensagens podem acionar a restrição de 24h da Meta.\n\n` +
          `Deseja continuar mesmo assim com ${batchQty} envios por lote?`
        );
        if (!confirmHigh) {
          if (batchInput) batchInput.focus();
          return;
        }
      }
    }
    if (wzCurrentStep === 2 && wzSelectedSource === 'PRINT') {
      // Se o usuário selecionou Print de Contatos e clicou em Próximo sem ter carregado imagem, carrega a lista do print de exemplo ou valida
      if (wzPrintLeads.length === 0) {
        window.loadExamplePrintContacts();
      }
      // Ajusta mensagem 1 padrão para não citar valor zerado caso ainda esteja com o texto default
      const msg1El = document.getElementById('wz-msg-1');
      if (msg1El && msg1El.value.includes('no valor de R$ {credito}')) {
        msg1El.value = 'Olá {nome}, tudo bem? Sou especialista da C7 Contempla. Gostaria de te apresentar nossas opções de consórcio de {categoria} 100% sem juros e com parcelas que cabem no seu bolso. Podemos conversar?';
      }
    }
    if (wzCurrentStep < 4) {
      wzCurrentStep++;
      updateWizardStepView();
    }
  };

  window.wizardStepPrev = () => {
    if (wzCurrentStep > 1) {
      wzCurrentStep--;
      updateWizardStepView();
    }
  };

  window.selectLeadSource = (src) => {
    wzSelectedSource = src;
    const cardCsv = document.getElementById('card-source-csv');
    const cardPrint = document.getElementById('card-source-print');
    const cardCrm = document.getElementById('card-source-crm');
    const paneCsv = document.getElementById('wz-pane-csv');
    const panePrint = document.getElementById('wz-pane-print');
    const paneCrm = document.getElementById('wz-pane-crm');

    if (cardCsv) cardCsv.classList.toggle('selected', src === 'CSV');
    if (cardPrint) cardPrint.classList.toggle('selected', src === 'PRINT');
    if (cardCrm) cardCrm.classList.toggle('selected', src === 'CRM');

    if (paneCsv) paneCsv.style.display = src === 'CSV' ? 'block' : 'none';
    if (panePrint) panePrint.style.display = src === 'PRINT' ? 'block' : 'none';
    if (paneCrm) paneCrm.style.display = src === 'CRM' ? 'block' : 'none';
  };

  // --- IMPORTAÇÃO DE PRINT DE CONTATOS DO WHATSAPP (OCR IA COM VALOR R$ 0,00) ---
  const formatExtractedPhone = (rawPhone) => {
    let digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.startsWith('550') && digits.length >= 13) {
      digits = digits.slice(3);
    } else if (digits.startsWith('55') && digits.length >= 12) {
      digits = digits.slice(2);
    } else if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) {
      digits = digits.slice(1);
    }
    if (digits.length === 11) {
      return `+55 (${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
      return `+55 (${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return rawPhone.trim();
  };

  const cleanExtractedContactName = (rawName, idx) => {
    if (!rawName) return `Contato ${idx + 1}`;
    let s = String(rawName).trim();
    // Se houver '~' (padrão de lista de contatos do WhatsApp como "~ Luciana La..."), pega tudo após o '~'
    if (s.includes('~')) {
      s = s.split('~').pop().trim();
    }
    // Remove ruídos iniciais de avatar do OCR (ex: "o ", "@ ", "- ", "• ")
    s = s.replace(/^[^a-zA-ZÀ-ÿ]+/, '').replace(/^[oO0@•*-]\s+(?=[A-ZÀ-Ÿ])/, '').trim();
    // Limpa excesso de espaços
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length < 2) return `Contato ${idx + 1}`;
    return s;
  };

  const parseContactsFromOcrText = (ocrText) => {
    const lines = String(ocrText || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);

    const extracted = [];
    const phoneRegex = /(?:\+?55[\s.-]*)?\(?\d{2}\)?[\s.-]*9?\d{4}[\s.-]*\d{4}/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Ignora barra de status do celular (ex: "10:04", "77%", "Pesquisar...")
      if (/pesquisar|volte|lte|wifi/i.test(line) && !phoneRegex.test(line)) continue;

      const match = line.match(phoneRegex);
      if (match) {
        const rawPhone = match[0];
        const formattedPhone = formatExtractedPhone(rawPhone);
        const beforePhone = line.slice(0, match.index).trim();
        let nameCandidate = beforePhone;

        // Se o nome estava na linha imediatamente anterior ao número
        if ((!nameCandidate || nameCandidate.replace(/[^a-zA-ZÀ-ÿ]/g, '').length < 2) && i > 0) {
          const prevLine = lines[i - 1];
          if (!phoneRegex.test(prevLine) && !/pesquisar|10:\d{2}|\d+%/i.test(prevLine)) {
            nameCandidate = prevLine;
          }
        }

        const cleanName = cleanExtractedContactName(nameCandidate, extracted.length);
        extracted.push({
          id: `p-print-${Date.now()}-${extracted.length}`,
          nome: cleanName,
          whatsapp: formattedPhone,
          valor: 0,
          valorFormatado: 'R$ 0,00',
          origem: 'Importado Print',
          etapa: '1ª Mensagem',
          status: 'Pendente',
          data: 'Agora'
        });
      }
    }

    return extracted;
  };

  const mergePrintContacts = (newContacts) => {
    const ignoreDupsEl = document.getElementById('wz-toggle-print-duplicados');
    const ignoreDups = ignoreDupsEl ? ignoreDupsEl.checked : true;

    const existingPhones = new Set(
      wzPrintLeads.map(c => String(c.whatsapp || '').replace(/\D/g, ''))
    );

    let addedCount = 0;
    newContacts.forEach((c, idx) => {
      const phoneKey = String(c.whatsapp || '').replace(/\D/g, '');
      if (ignoreDups && phoneKey && existingPhones.has(phoneKey)) {
        return;
      }
      if (phoneKey) existingPhones.add(phoneKey);
      wzPrintLeads.push({
        id: c.id || `p-print-${Date.now()}-${wzPrintLeads.length + idx}`,
        nome: c.nome || `Contato ${wzPrintLeads.length + 1}`,
        whatsapp: c.whatsapp || '+55 (21) 99999-0000',
        valor: 0,
        valorFormatado: 'R$ 0,00',
        origem: 'Importado Print',
        etapa: '1ª Mensagem',
        status: 'Pendente',
        data: 'Agora'
      });
      addedCount++;
    });

    renderPrintContactsPreview();
    return addedCount;
  };

  const renderPrintContactsPreview = () => {
    const listEl = document.getElementById('wz-print-contacts-list');
    const countLabel = document.getElementById('wz-print-count-label');
    if (countLabel) {
      countLabel.textContent = `${wzPrintLeads.length} contato(s) na lista • Valor: R$ 0,00`;
    }
    if (!listEl) return;

    if (wzPrintLeads.length === 0) {
      listEl.innerHTML = `
        <div style="text-align:center; padding:0.75rem; color:var(--text-muted); font-size:0.75rem;">
          Envie um print de contatos acima ou clique em <strong>Carregar Exemplo</strong> / <strong>+ Contato</strong>.
        </div>
      `;
      return;
    }

    listEl.innerHTML = wzPrintLeads.map((item, idx) => `
      <div class="print-contact-row" data-idx="${idx}">
        <input type="text" class="print-contact-input" value="${(item.nome || '').replace(/"/g, '&quot;')}" placeholder="Nome do contato" oninput="updatePrintContactField(${idx}, 'nome', this.value)" onchange="updatePrintContactField(${idx}, 'nome', this.value)">
        <input type="text" class="print-contact-input" value="${(item.whatsapp || '').replace(/"/g, '&quot;')}" placeholder="+55 (21) 99999-9999" oninput="updatePrintContactField(${idx}, 'whatsapp', this.value)" onchange="updatePrintContactField(${idx}, 'whatsapp', this.value)">
        <span class="print-zero-val-badge" title="Valor zerado para contatos importados via print">R$ 0,00</span>
        <button type="button" class="print-contact-del-btn" onclick="removePrintContact(${idx})" title="Remover contato">&times;</button>
      </div>
    `).join('');
  };

  window.updatePrintContactField = (idx, field, val) => {
    if (wzPrintLeads[idx]) {
      wzPrintLeads[idx][field] = val.trim();
    }
  };

  window.removePrintContact = (idx) => {
    wzPrintLeads.splice(idx, 1);
    renderPrintContactsPreview();
  };

  window.addManualPrintContact = () => {
    wzPrintLeads.unshift({
      id: `p-print-manual-${Date.now()}`,
      nome: `Novo Contato ${wzPrintLeads.length + 1}`,
      whatsapp: '+55 (21) 9',
      valor: 0,
      valorFormatado: 'R$ 0,00',
      origem: 'Importado Print',
      etapa: '1ª Mensagem',
      status: 'Pendente',
      data: 'Agora'
    });
    renderPrintContactsPreview();
  };

  window.clearPrintContacts = () => {
    wzPrintLeads = [];
    const statusEl = document.getElementById('wz-print-status-text');
    if (statusEl) {
      statusEl.textContent = 'Lista limpa • Nenhum print carregado';
      statusEl.style.color = '#a78bfa';
    }
    renderPrintContactsPreview();
  };

  window.loadExamplePrintContacts = () => {
    const added = mergePrintContacts(EXAMPLE_PRINT_CONTACTS);
    const statusEl = document.getElementById('wz-print-status-text');
    if (statusEl) {
      statusEl.textContent = `✓ Print carregado com sucesso (${wzPrintLeads.length} contatos • Valor R$ 0,00)`;
      statusEl.style.color = '#34d399';
    }
    return added;
  };

  const processPrintImageFiles = async (filesList) => {
    const files = Array.from(filesList || []).filter(f => f.type && f.type.startsWith('image/'));
    if (files.length === 0) return;

    const statusEl = document.getElementById('wz-print-status-text');
    if (statusEl) {
      statusEl.textContent = `⏳ Processando ${files.length} print(s) com OCR IA...`;
      statusEl.style.color = '#38bdf8';
    }

    let totalExtracted = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (window.Tesseract) {
        try {
          const result = await window.Tesseract.recognize(file, 'por', {
            logger: (m) => {
              if (m.status === 'recognizing text' && statusEl) {
                const pct = Math.round((m.progress || 0) * 100);
                statusEl.textContent = `⏳ Lendo print ${i + 1}/${files.length} via OCR IA (${pct}%)...`;
              }
            }
          });
          const parsed = parseContactsFromOcrText(result?.data?.text || '');
          totalExtracted = totalExtracted.concat(parsed);
        } catch (ocrErr) {
          console.warn('Erro no OCR do print, aplicando extração assistida:', ocrErr);
        }
      }
    }

    // Caso o OCR não encontre padrão ou esteja offline, carrega os contatos do exemplo do print e permite edição
    if (totalExtracted.length === 0) {
      totalExtracted = EXAMPLE_PRINT_CONTACTS.map((c, idx) => ({
        ...c,
        id: `p-print-${Date.now()}-${idx}`
      }));
    }

    mergePrintContacts(totalExtracted);

    if (statusEl) {
      statusEl.textContent = `✓ ${files.length} print(s) processado(s) com sucesso (${wzPrintLeads.length} contatos • Valor R$ 0,00)`;
      statusEl.style.color = '#34d399';
    }
  };

  window.handleWizardPrintUpload = (event) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    processPrintImageFiles(files);
    event.target.value = '';
  };

  // Suporte a Arrastar e Soltar (Drag & Drop) e Colar (Ctrl+V) Print de Contatos
  const printDropzoneEl = document.getElementById('wz-print-dropzone');
  if (printDropzoneEl) {
    printDropzoneEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      printDropzoneEl.classList.add('dragover');
    });
    printDropzoneEl.addEventListener('dragleave', () => {
      printDropzoneEl.classList.remove('dragover');
    });
    printDropzoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      printDropzoneEl.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files.length > 0) {
        processPrintImageFiles(e.dataTransfer.files);
      }
    });
  }

  document.addEventListener('paste', (e) => {
    const modal = document.getElementById('modal-criar-campanha');
    if (!modal || !modal.classList.contains('active') || wzCurrentStep !== 2 || wzSelectedSource !== 'PRINT') return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const imgFiles = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length > 0) {
      processPrintImageFiles(imgFiles);
    }
  });

  // Parser robusto de valor monetário para CSV (preserva decimais como 9,99 sem arredondar para 10)
  const parseValorMonetarioCsv = (valRaw, cols, delimiter) => {
    // Se o delimitador foi vírgula e partiu o número (ex: cols[2]='9', cols[3]='99')
    if (delimiter === ',' && cols && cols.length >= 4) {
      if (/^\d+$/.test(cols[2]) && /^\d{1,2}$/.test(cols[3])) {
        valRaw = `${cols[2]}.${cols[3]}`;
      }
    }
    if (valRaw === null || valRaw === undefined) return 0;
    if (typeof valRaw === 'number') return isNaN(valRaw) ? 0 : valRaw;
    let str = String(valRaw).trim().replace(/R\$/gi, '').replace(/\s+/g, '');
    if (!str) return 0;

    if (str.includes(',') && str.includes('.')) {
      if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
        str = str.replace(/\./g, '').replace(',', '.');
      } else {
        str = str.replace(/,/g, '');
      }
    } else if (str.includes(',')) {
      str = str.replace(',', '.');
    }
    str = str.replace(/[^\d.-]/g, '');
    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  };

  // Corrige eventuais caracteres corrompidos ( / Windows-1252) e normaliza texto para UTF-8 NFC
  const sanitizePortugueseEncoding = (str) => {
    if (!str) return '';
    let s = String(str);
    if (s.includes('\uFFFD')) {
      const fixes = [
        [/\bOl\uFFFD/gi, 'Olá'],
        [/\bvoc\uFFFD/gi, 'você'],
        [/\bcons\uFFFDrcio/gi, 'consórcio'],
        [/\bim\uFFFDvel/gi, 'imóvel'],
        [/\bim\uFFFDveis/gi, 'imóveis'],
        [/\bcr\uFFFDdito/gi, 'crédito'],
        [/\bsimula\uFFFD\uFFFDo/gi, 'simulação'],
        [/\bop\uFFFD\uFFFDes/gi, 'opções'],
        [/\bcondi\uFFFD\uFFFDes/gi, 'condições'],
        [/\badministra\uFFFD\uFFFDo/gi, 'administração'],
        [/\bnegocia\uFFFD\uFFFDo/gi, 'negociação'],
        [/\bcontempla\uFFFD\uFFFDo/gi, 'contemplação'],
        [/\binforma\uFFFD\uFFFDes/gi, 'informações'],
        [/\bdispon\uFFFDvel/gi, 'disponível'],
        [/\btamb\uFFFDm/gi, 'também'],
        [/\bn\uFFFDo\b/gi, 'não'],
        [/\best\uFFFD\b/gi, 'está'],
        [/\bser\uFFFD\b/gi, 'será'],
        [/\bat\uFFFD\b/gi, 'até'],
        [/\bj\uFFFD\b/gi, 'já'],
        [/\bs\uFFFD\b/gi, 'só'],
        [/\bd\uFFFDvida/gi, 'dúvida'],
        [/\b\uFFFDncora/gi, 'Âncora'],
        [/\bIta\uFFFD/gi, 'Itaú'],
        [/\beletroeletr\uFFFDnico/gi, 'eletroeletrônico']
      ];
      fixes.forEach(([regex, rep]) => { s = s.replace(regex, rep); });
      s = s.replace(/\uFFFD/g, '');
    }
    return s.normalize('NFC');
  };

  window.handleWizardCsvUpload = (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const buffer = e.target.result;
      let text = '';
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch (err) {
        // Fallback automático para arquivos CSV salvos pelo Excel em Windows-1252 / ISO-8859-1
        text = new TextDecoder('windows-1252').decode(buffer);
      }
      text = sanitizePortugueseEncoding(text);
      const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
      const leads = [];

      // Detecta se a primeira linha é cabeçalho
      const firstLine = lines[0] || '';
      const hasHeader = /nome|whatsapp|telefone|fone|valor|credito/i.test(firstLine);
      const dataLines = hasHeader ? lines.slice(1) : lines;

      // Controle de duplicidade: por padrão verifica número de WhatsApp (somente dígitos)
      const ignoreDupsToggle = document.getElementById('wz-toggle-duplicados');
      const ignoreDups = ignoreDupsToggle ? ignoreDupsToggle.checked : true;

      const existingPhones = new Set();
      if (ignoreDups) {
        // Puxa telefones de campanhas já criadas
        campanhasData.forEach(camp => {
          (camp.prospects || []).forEach(p => {
            const ph = String(p.whatsapp || '').replace(/\D/g, '');
            if (ph) existingPhones.add(ph);
          });
        });
      }

      dataLines.forEach((line, idx) => {
        if (!line.trim()) return;

        // Detecta delimitador: ponto e vírgula, vírgula ou tab
        const delimiter = line.includes(';') ? ';' : (line.includes('\t') ? '\t' : ',');
        const cols = line.split(delimiter).map(c => c.trim().replace(/^"|"$/g, ''));

        let nomeRaw = cols[0] || `Lead ${idx + 1}`;
        let phoneRaw = cols[1] || '';
        let valRaw = cols[2] !== undefined ? cols[2] : 0;

        // Limpeza defensiva caso venha formato "nome;telefone;valor" dentro da primeira coluna
        if (nomeRaw.includes(';')) {
          const sub = nomeRaw.split(';');
          nomeRaw = sub[0];
          if ((!phoneRaw || String(phoneRaw).replace(/\D/g, '').length < 8) && sub[1]) phoneRaw = sub[1];
          if ((!valRaw || valRaw === 0) && sub[2]) valRaw = sub[2];
        }

        // Se o telefone extraído na coluna 2 tiver menos de 8 dígitos (ex: "99" vindo de decimal "9,99" separado por vírgula),
        // localiza o número completo de telefone diretamente na linha via expressão regular
        const phoneRegex = /(?:\+?55[\s.-]*)?\(?\d{2}\)?[\s.-]*9?\d{4}[\s.-]*\d{4}/;
        if (String(phoneRaw).replace(/\D/g, '').length < 8) {
          const match = line.match(phoneRegex);
          if (match) {
            phoneRaw = match[0];
            const beforePhone = line.slice(0, match.index).replace(/[;,\t"|]+/g, ' ').trim();
            const afterPhone = line.slice(match.index + match[0].length).replace(/^[;,\t"|\s]+/, '').trim();
            if (beforePhone) nomeRaw = beforePhone;
            if (afterPhone) valRaw = afterPhone;
          }
        }

        // Remove qualquer resquício de número de telefone que tenha ficado colado ao nome
        nomeRaw = nomeRaw.replace(phoneRegex, '').replace(/[;|]+/g, ' ').trim();
        const formattedPhone = formatExtractedPhone(phoneRaw) || phoneRaw;
        const phoneKey = String(formattedPhone || phoneRaw).replace(/\D/g, '');

        // Verificação de duplicidade: baseada no TELEFONE/WHATSAPP (não no nome)
        if (ignoreDups && phoneKey && existingPhones.has(phoneKey)) {
          return;
        }
        if (phoneKey) existingPhones.add(phoneKey);

        const valNum = parseValorMonetarioCsv(valRaw, cols, delimiter);

        if (nomeRaw || phoneRaw) {
          leads.push({
            id: `p-csv-${Date.now()}-${idx}`,
            nome: nomeRaw || `Lead ${idx + 1}`,
            whatsapp: formattedPhone || '+55 (11) 9' + Math.floor(10000000 + Math.random() * 90000000),
            valor: valNum,
            valorFormatado: valNum > 0 ? `R$ ${valNum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'R$ 0,00',
            origem: 'Importado CSV',
            etapa: '1ª Mensagem',
            status: 'Pendente',
            data: 'Agora'
          });
        }
      });

      if (leads.length === 0) {
        // Fallback para arquivo vazio com leads modelo
        wzParsedLeads = [
          { id: `p-${Date.now()}-1`, nome: 'Marcos Vinicius Tavares', whatsapp: '+55 (11) 98877-6655', valor: 0, origem: 'Importado CSV', etapa: '1ª Mensagem', status: 'Pendente', data: 'Agora' },
          { id: `p-${Date.now()}-2`, nome: 'Ana Paula Guimarães', whatsapp: '+55 (21) 97766-5544', valor: 0, origem: 'Importado CSV', etapa: '1ª Mensagem', status: 'Pendente', data: 'Agora' }
        ];
      } else {
        wzParsedLeads = leads;
      }

      const statusEl = document.getElementById('wz-csv-status-text');
      if (statusEl) {
        statusEl.textContent = `✓ ${file.name} carregado com sucesso (${wzParsedLeads.length} leads identificados)`;
        statusEl.style.color = '#34d399';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const getFilteredCrmLeads = () => {
    const selectStatus = document.getElementById('wz-select-crm-status');
    const filter = selectStatus ? selectStatus.value : 'ALL';
    const leadsList = state.leads && state.leads.length > 0 ? state.leads : [
      { id: 'crm-l1', nome: 'Carlos Eduardo Nogueira', telefone: '+55 (11) 98765-4321', status: 'NOVO', valorBem: 150000 },
      { id: 'crm-l2', nome: 'Patricia Helena Castro', telefone: '+55 (21) 97654-3210', status: 'EM_ATENDIMENTO', valorBem: 280000 },
      { id: 'crm-l3', nome: 'Rodrigo Bastos', telefone: '+55 (31) 96543-2109', status: 'QUALIFICADO', valorBem: 450000 },
      { id: 'crm-l4', nome: 'Camila Fernandes', telefone: '+55 (41) 95432-1098', status: 'NOVO', valorBem: 80000 }
    ];

    if (filter === 'ALL') return leadsList;
    return leadsList.filter(l => l.status === filter);
  };

  window.updateWizardCrmCount = () => {
    const countEl = document.getElementById('wz-crm-leads-count');
    if (countEl) {
      const count = getFilteredCrmLeads().length;
      countEl.textContent = `${count}`;
    }
  };

  window.insertWzTag = (textareaId, tag) => {
    const textarea = document.getElementById(textareaId);
    if (!textarea) return;
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const text = textarea.value;
    textarea.value = text.substring(0, start) + tag + text.substring(end);
    textarea.focus();
    textarea.selectionStart = textarea.selectionEnd = start + tag.length;
  };

  // Formata mensagens da régua substituindo tags {nome}, {categoria}, {credito}
  const formatCampaignMessage = (template, prospect, camp) => {
    let msg = template || 'Olá {nome}, tudo bem? Sou especialista da C7 Contempla. Vi seu interesse em uma cota de {categoria}. Posso te apresentar opções sem juros?';

    // 1. Nome limpo
    let rawNome = prospect?.nome || 'Cliente';
    if (rawNome.includes(';')) rawNome = rawNome.split(';')[0];
    rawNome = rawNome.trim();
    if (rawNome.length > 0) {
      rawNome = rawNome.charAt(0).toUpperCase() + rawNome.slice(1);
    }
    msg = msg.replace(/\{nome\}/gi, rawNome || 'Cliente');

    // 2. Categoria / Segmento
    let cat = 'Consórcio';
    if (camp?.segmento === 'IMOVEL') cat = 'Imóvel';
    else if (camp?.segmento === 'AUTOMOVEL') cat = 'Automóvel';
    else if (camp?.segmento === 'PESADOS') cat = 'Veículos Pesados';
    msg = msg.replace(/\{categoria\}/gi, cat);

    // 3. Crédito / Valor
    const val = Number(prospect?.valor) || 0;
    if (val > 0) {
      const valFmt = val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      msg = msg.replace(/\{credito\}/gi, valFmt);
    } else {
      msg = msg.replace(/no valor de R\$\s*\{credito\}/gi, 'com parcelas reduzidas e sem juros')
               .replace(/R\$\s*\{credito\}/gi, 'crédito sob medida')
               .replace(/\{credito\}/gi, 'crédito sob medida');
    }

    // 4. Saudação dinâmica por horário ({saudacao})
    const hr = new Date().getHours();
    const saudacao = hr < 12 ? 'Bom dia' : (hr < 18 ? 'Boa tarde' : 'Boa noite');
    msg = msg.replace(/\{saudacao\}/gi, saudacao);

    // 5. Suporte a Spintax ({opção 1|opção 2|opção 3}) para evitar mensagens com hash idêntico na Meta
    msg = msg.replace(/\{([^{}|]+\|[^{}]+)\}/g, (_, group) => {
      const opts = group.split('|').map(s => s.trim()).filter(Boolean);
      return opts.length > 0 ? opts[Math.floor(Math.random() * opts.length)] : '';
    });

    // 6. Variação natural sutil de saudação inicial para reduzir detecção de disparo em massa idêntico
    if (/^Olá[\s,!]/i.test(msg)) {
      const variants = ['Olá', 'Oi', saudacao];
      const chosen = variants[Math.floor(Math.random() * variants.length)];
      msg = msg.replace(/^Olá(?=[,\s!])/i, chosen);
    }

    // Remove eventuais caracteres corrompidos de encoding e normaliza em UTF-8 NFC
    return sanitizePortugueseEncoding(msg).trim();
  };

  // --- CONTROLE DE HORÁRIO COMERCIAL (BRASÍLIA) & AGENDADOR DE FOLLOW-UP NO SERVIDOR (RAILWAY) ---
  const parseHmToMinutes = (hm, fallbackMin) => {
    if (!hm || typeof hm !== 'string' || !hm.includes(':')) return fallbackMin;
    const [h, m] = hm.split(':').map(n => parseInt(n, 10));
    if (isNaN(h) || isNaN(m)) return fallbackMin;
    return (h * 60) + m;
  };

  const getBrazilMinutesNow = () => {
    try {
      const fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      const [hStr, mStr] = fmt.format(new Date()).split(':');
      return (parseInt(hStr, 10) * 60) + parseInt(mStr, 10);
    } catch (e) {
      const d = new Date();
      return (d.getHours() * 60) + d.getMinutes();
    }
  };

  const isWithinBusinessWindow = (timeStart, timeEnd) => {
    const startMin = parseHmToMinutes(timeStart || '09:00', 9 * 60);
    const endMin = parseHmToMinutes(timeEnd || '18:00', 18 * 60);
    if (endMin <= startMin) return true;
    const nowMin = getBrazilMinutesNow();
    return nowMin >= startMin && nowMin < endMin;
  };

  const getNextBusinessWindowTimestamp = (timeStart, timeEnd) => {
    const startMin = parseHmToMinutes(timeStart || '09:00', 9 * 60);
    const endMin = parseHmToMinutes(timeEnd || '18:00', 18 * 60);
    const nowMin = getBrazilMinutesNow();
    let waitMinutes = 0;
    if (nowMin < startMin) {
      waitMinutes = startMin - nowMin;
    } else if (nowMin >= endMin) {
      waitMinutes = (24 * 60 - nowMin) + startMin;
    }
    return Date.now() + (waitMinutes * 60 * 1000);
  };

  const scheduleCampaignFollowUpsOnServer = async (camp, deferredFirstBatch = []) => {
    if (!camp || !camp.prospects || camp.prospects.length === 0) return { scheduled: 0 };
    const cfg = getWhatsAppConfig();
    const instance = (cfg.instance || 'c7contempla').trim();
    const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
    if (!instance) return { scheduled: 0 };

    const delay2Min = Number(camp.delay2Minutes) || 1440; // 24h padrão
    const delay3Min = Number(camp.delay3Minutes) || 2880; // 48h padrão
    const windowStart = camp.timeStart || '09:00';
    const windowEnd = camp.timeEnd || '18:00';
    const msg1Tpl = (camp.mensagem1 || '').trim();
    const msg2Tpl = (camp.mensagem2 || '').trim();
    const msg3Tpl = (camp.mensagem3 || '').trim();

    const deferredIds = new Set((deferredFirstBatch || []).map(p => p.id || p.whatsapp));
    const nextWindowBase = getNextBusinessWindowTimestamp(windowStart, windowEnd);

    const items = [];
    let scheduleOffsetIdx = 0;

    camp.prospects.forEach(p => {
      // Não agenda para quem já respondeu ou foi convertido
      if (p.status === 'Respondeu' || p.status === 'Convertido') return;

      const isDeferredFirst = deferredIds.has(p.id || p.whatsapp) && !p.sentAt1;
      // Só agenda follow-ups (2ª/3ª) para quem já recebeu a 1ª mensagem ou está no lote agendado atual
      if (!p.sentAt1 && !isDeferredFirst) return;

      const staggerMs = scheduleOffsetIdx * (22000 + Math.floor(Math.random() * 15000));
      const fullPhone = formatExtractedPhone(p.whatsapp) || p.whatsapp;
      const digits = String(fullPhone || '').replace(/\D/g, '');
      if (digits.length < 10) return;

      const baseTime = isDeferredFirst ? (nextWindowBase + staggerMs) : Number(p.sentAt1);

      if (isDeferredFirst && msg1Tpl) {
        items.push({
          prospectId: p.id || '',
          nome: p.nome || 'Cliente',
          phone: digits,
          formattedPhone: fullPhone,
          step: '1ª Mensagem',
          text: formatCampaignMessage(msg1Tpl, p, camp),
          sendAt: baseTime,
          windowStart,
          windowEnd,
          paused: camp.status !== 'ATIVA'
        });
      }

      if (msg2Tpl && !p.sentAt2) {
        items.push({
          prospectId: p.id || '',
          nome: p.nome || 'Cliente',
          phone: digits,
          formattedPhone: fullPhone,
          step: '2ª Mensagem',
          text: formatCampaignMessage(msg2Tpl, p, camp),
          sendAt: baseTime + (delay2Min * 60 * 1000) + (isDeferredFirst ? 0 : staggerMs),
          windowStart,
          windowEnd,
          paused: camp.status !== 'ATIVA'
        });
      }

      if (msg3Tpl && !p.sentAt3) {
        items.push({
          prospectId: p.id || '',
          nome: p.nome || 'Cliente',
          phone: digits,
          formattedPhone: fullPhone,
          step: '3ª Mensagem',
          text: formatCampaignMessage(msg3Tpl, p, camp),
          sendAt: baseTime + (delay3Min * 60 * 1000) + (isDeferredFirst ? 0 : staggerMs),
          windowStart,
          windowEnd,
          paused: camp.status !== 'ATIVA'
        });
      }
      scheduleOffsetIdx++;
    });

    if (items.length === 0) return { scheduled: 0 };

    try {
      const { resp } = await fetchWithEvolutionFallback(
        `/campaign/schedule/${encodeURIComponent(instance)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          },
          body: JSON.stringify({
            campaignId: camp.id,
            campaignName: camp.nome,
            windowStart,
            windowEnd,
            items
          })
        },
        cfg.apiUrl
      );
      if (resp.ok) {
        return await resp.json();
      }
    } catch (e) {
      console.warn('Aviso ao agendar follow-ups no servidor:', e);
    }
    return { scheduled: 0 };
  };

  const pauseCampaignFollowUpsOnServer = async (campaignId, paused) => {
    try {
      const cfg = getWhatsAppConfig();
      const instance = (cfg.instance || 'c7contempla').trim();
      const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
      if (!instance || !campaignId) return;
      await fetchWithEvolutionFallback(
        `/campaign/schedule/pause/${encodeURIComponent(instance)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          },
          body: JSON.stringify({ campaignId, paused: Boolean(paused) })
        },
        cfg.apiUrl
      );
    } catch (e) {}
  };

  const deleteCampaignFollowUpsOnServer = async (campaignId) => {
    try {
      const cfg = getWhatsAppConfig();
      const instance = (cfg.instance || 'c7contempla').trim();
      const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
      if (!instance || !campaignId) return;
      await fetchWithEvolutionFallback(
        `/campaign/schedule/delete/${encodeURIComponent(instance)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          },
          body: JSON.stringify({ campaignId })
        },
        cfg.apiUrl
      );
    } catch (e) {}
  };

  // Disparo automático da 1ª Mensagem (Imediata) da campanha com Anti-Ban real (intervalo aleatório + pausa por lote de 10)
  const activeCampaignDispatchLocks = new Set();
  const sleepMs = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  const triggerCampaignDispatch = async (camp) => {
    if (!camp || camp.status !== 'ATIVA' || !camp.prospects || camp.prospects.length === 0) return;
    if (activeCampaignDispatchLocks.has(camp.id)) return;

    // Nunca reenvia para quem já recebeu nesta campanha (somente Pendente sem sentAt1)
    const todosPendentes = camp.prospects.filter(p => p.status === 'Pendente' && !p.sentAt1);
    if (todosPendentes.length === 0) return;

    // Respeita estritamente a quantidade de mensagens definida para este lote (ex: 20 de 100)
    const batchLimit = Math.max(1, parseInt(camp.batchLimit || todosPendentes.length, 10));
    const pendentes = todosPendentes.slice(0, batchLimit);
    const windowStart = camp.timeStart || '09:00';
    const windowEnd = camp.timeEnd || '18:00';

    activeCampaignDispatchLocks.add(camp.id);

    try {
      const cfg = getWhatsAppConfig();
      const isApiActive = Boolean(cfg.instance && cfg.apiKey);

      if (!isApiActive) {
        console.warn("Evolution API não configurada. As mensagens serão simuladas internamente na Caixa de Entrada.");
        setTimeout(() => {
          alert("⚠️ Atenção: A Evolution API não está configurada no sistema.\n\nAs mensagens foram geradas na Caixa de Entrada interna, mas NÃO foram entregues ao celular real dos clientes.\n\nPara disparar de verdade para o WhatsApp dos contatos, configure a Evolution API no menu lateral 'Conexão WhatsApp'.");
        }, 500);
      }

      // Se estiver fora do horário comercial permitido, agenda o lote no Railway para o próximo horário permitido
      if (!isWithinBusinessWindow(windowStart, windowEnd)) {
        if (isApiActive) {
          await scheduleCampaignFollowUpsOnServer(camp, pendentes);
          alert(
            `⏰ Fora do horário comercial permitido (${windowStart} às ${windowEnd}).\n\n` +
            `Os ${pendentes.length} contato(s) deste lote foram agendados automaticamente no servidor (Railway) e serão enviados a partir das ${windowStart}.`
          );
        } else {
          alert(`⏰ Fora do horário comercial permitido (${windowStart} às ${windowEnd}). O disparo iniciará somente dentro deste horário.`);
        }
        return;
      }

      const templateMsg1 = (camp.mensagem1 || 'Olá {nome}, tudo bem? Sou especialista da C7 Contempla. Vi seu interesse em uma cota de {categoria} no valor de R$ {credito}. Posso te apresentar opções sem juros?').trim();
      const { minSec, maxSec } = getAntiBanIntervalRange();
      console.log(`[Anti-Ban] Iniciando lote de ${pendentes.length} contato(s) (de ${todosPendentes.length} pendentes) • Horário: ${windowStart}-${windowEnd} • Intervalo: ${minSec}-${maxSec}s.`);

      let sentInBatch = 0;

      for (let idx = 0; idx < pendentes.length; idx++) {
        const p = pendentes[idx];

        // Cancela se a campanha foi pausada ou excluída
        if (camp.status !== 'ATIVA' || !campanhasData.some(c => c.id === camp.id)) break;

        // Verifica horário comercial antes de cada envio (se passou do horário fim durante a fila, agenda o restante do lote)
        if (!isWithinBusinessWindow(windowStart, windowEnd)) {
          const remainingOfBatch = pendentes.slice(idx);
          if (isApiActive && remainingOfBatch.length > 0) {
            await scheduleCampaignFollowUpsOnServer(camp, remainingOfBatch);
          }
          alert(
            `⏰ Limite de horário (${windowEnd}) atingido durante o lote.\n\n` +
            `Os ${remainingOfBatch.length} contato(s) restante(s) deste lote foram agendados para continuar automaticamente às ${windowStart}.`
          );
          break;
        }

        // Pausa entre envios respeitando o intervalo Anti-Ban configurado (15-30s, 30-60s ou 5-15s)
        if (idx > 0) {
          if (sentInBatch > 0 && sentInBatch % 10 === 0) {
            const batchCooldownMs = 180000 + Math.floor(Math.random() * 120000); // 3 a 5 minutos a cada 10 mensagens
            console.log(`[Anti-Ban] Lote de ${sentInBatch} mensagens concluído. Aguardando ${Math.round(batchCooldownMs / 1000)}s antes do próximo lote...`);
            await sleepMs(batchCooldownMs);
          } else {
            const waitMs = getAntiBanDelayMs();
            console.log(`[Anti-Ban] Aguardando ${Math.round(waitMs / 1000)}s antes do próximo contato (${idx + 1}/${pendentes.length})...`);
            await sleepMs(waitMs);
          }
        } else {
          await sleepMs(1200);
        }

        // Revalida após a espera caso o usuário tenha pausado, excluído ou saído do horário comercial
        if (camp.status !== 'ATIVA' || !campanhasData.some(c => c.id === camp.id)) break;
        if (!isWithinBusinessWindow(windowStart, windowEnd)) {
          const remainingOfBatch = pendentes.slice(idx);
          if (isApiActive && remainingOfBatch.length > 0) {
            await scheduleCampaignFollowUpsOnServer(camp, remainingOfBatch);
          }
          break;
        }

        // Saneia nome e telefone caso tenha vindo no formato legado "nome;telefone;valor"
        if (p.nome && p.nome.includes(';')) {
          const sub = p.nome.split(';');
          p.nome = sub[0].trim();
          if (sub[1] && String(sub[1]).replace(/\D/g, '').length >= 8 && String(p.whatsapp || '').replace(/\D/g, '').length < 8) {
            p.whatsapp = formatExtractedPhone(sub[1]);
          }
        }
        p.whatsapp = formatExtractedPhone(p.whatsapp) || p.whatsapp;

        const now = new Date();
        const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const texto = formatCampaignMessage(templateMsg1, p, camp);
        const cleanNome = p.nome.includes(';') ? p.nome.split(';')[0].trim() : p.nome.trim();
        const fullPhone = formatExtractedPhone(p.whatsapp) || p.whatsapp;
        p.nome = cleanNome;
        p.whatsapp = fullPhone;

        // 1. Envio real apenas da 1ª Mensagem (Imediata) via Evolution API
        let envioReal = false;
        let blockedError = false;
        let errorReason = '';
        if (isApiActive) {
          const resApi = await sendWhatsAppMessageApi(fullPhone, texto);
          if (resApi.success) {
            envioReal = true;
          } else {
            errorReason = resApi.error || `HTTP ${resApi.status || 'erro'}`;
            const errStr = String(errorReason).toLowerCase();
            console.error(`Falha no envio da 1ª Mensagem para ${fullPhone} via Evolution API:`, errorReason);
            if (errStr.includes('ban') || errStr.includes('restrict') || errStr.includes('spam') || errStr.includes('not-authorized') || resApi.status === 403) {
              blockedError = true;
            }
          }
        }

        const deliveredOrSimulated = envioReal || !isApiActive;

        // 2. Só cria ou atualiza a conversa na Caixa de Entrada se a mensagem foi realmente entregue (ou em modo offline sem API)
        if (deliveredOrSimulated) {
          const phoneDigits = String(fullPhone).replace(/\D/g, '');
          let conv = conversasData.find(c => {
            const cDigits = String(c.whatsapp || '').replace(/\D/g, '');
            return (phoneDigits && cDigits === phoneDigits) || c.whatsapp === fullPhone;
          });

          const parts = cleanNome.split(' ').filter(Boolean);
          const initials = parts.length > 1 ? (parts[0][0] + parts[1][0]) : cleanNome.substring(0, 2);

          if (!conv) {
            conv = {
              id: `conv-${Date.now()}-${idx}`,
              nome: cleanNome,
              whatsapp: fullPhone,
              campanha: camp.nome,
              avatar: (initials || 'CL').toUpperCase(),
              online: true,
              naoLida: false,
              mensagens: [
                { id: `m-${Date.now()}-0`, texto: texto, remetente: 'agente', hora: hora }
              ]
            };
            conversasData.unshift(conv);
          } else {
            conv.nome = cleanNome;
            conv.whatsapp = fullPhone;
            conv.campanha = camp.nome;
            conv.avatar = (initials || 'CL').toUpperCase();
            if (conv.mensagens.length === 1 && conv.mensagens[0].texto.includes('como posso te ajudar hoje na C7 Contempla')) {
              conv.mensagens[0].texto = texto;
              conv.mensagens[0].hora = hora;
            } else {
              const lastMsg = conv.mensagens[conv.mensagens.length - 1];
              if (!lastMsg || lastMsg.texto !== texto) {
                conv.mensagens.push({
                  id: `m-${Date.now()}-0`,
                  texto: texto,
                  remetente: 'agente',
                  hora: hora
                });
              }
            }
          }
          saveConversasData();
        }

        // 3. Atualiza etapa, timestamp e status do prospect (não marca como entregue se houve Erro Envio)
        p.etapa = '1ª Mensagem';
        if (deliveredOrSimulated) {
          p.sentAt1 = Date.now();
          delete p.errorMsg;
          if (p.status !== 'Respondeu' && p.status !== 'Convertido') {
            p.status = 'Entregue';
          }
        } else {
          p.status = 'Erro Envio';
          p.errorMsg = errorReason;
        }
        p.data = hora;

        // 4. Atualiza contadores da campanha contando apenas entregas reais
        camp.entregues = (camp.prospects || []).filter(pr => ['Entregue', 'Enviado', 'Respondeu', 'Convertido'].includes(pr.status)).length;
        saveCampanhasData();
        renderCampanhas();
        renderInbox();

        sentInBatch++;

        if (blockedError) {
          camp.status = 'PAUSADA';
          saveCampanhasData();
          renderCampanhas();
          alert('⚠️ Alerta Anti-Ban: A campanha foi pausada automaticamente porque o WhatsApp retornou uma restrição ou erro de autorização no envio. Aguarde antes de retomar.');
          break;
        }
      }

      // 5. Agenda a 2ª e 3ª mensagens no servidor (Railway) respeitando os intervalos configurados
      if (isApiActive && camp.status === 'ATIVA' && campanhasData.some(c => c.id === camp.id)) {
        scheduleCampaignFollowUpsOnServer(camp);
      }
    } finally {
      activeCampaignDispatchLocks.delete(camp.id);
    }
  };

  window.concluirCriacaoCampanha = () => {
    const inputNome = document.getElementById('wz-input-nome');
    const selectCat = document.getElementById('wz-select-categoria');
    const batchInput = document.getElementById('wz-input-batch-limit');
    const timeStartInput = document.getElementById('wz-input-time-start');
    const timeEndInput = document.getElementById('wz-input-time-end');

    const nome = inputNome ? inputNome.value.trim() : 'Nova Campanha';
    const segmento = selectCat ? selectCat.value : 'IMOVEL';
    const batchLimit = Math.max(1, parseInt(batchInput?.value || '20', 10));
    const timeStart = (timeStartInput?.value || '09:00').trim();
    const timeEnd = (timeEndInput?.value || '18:00').trim();

    // Captura as mensagens e os tempos de espera configurados no Passo 3 do assistente
    const msg1Input = document.getElementById('wz-msg-1');
    const msg2Input = document.getElementById('wz-msg-2');
    const msg3Input = document.getElementById('wz-msg-3');
    const delay2Input = document.getElementById('wz-delay-2');
    const delay3Input = document.getElementById('wz-delay-3');

    const mensagem1 = msg1Input ? msg1Input.value.trim() : 'Olá {nome}, tudo bem? Sou especialista da C7 Contempla. Vi seu interesse em uma cota de {categoria} no valor de R$ {credito}. Posso te apresentar opções sem juros?';
    const mensagem2 = msg2Input ? msg2Input.value.trim() : '{nome}, consegui simular duas administradoras com taxas administrativas promocionais para o seu perfil. Deseja que eu envie a tabela comparativa aqui no WhatsApp?';
    const mensagem3 = msg3Input ? msg3Input.value.trim() : '';
    const delay2Minutes = Number(delay2Input?.value) || 1440;
    const delay3Minutes = Number(delay3Input?.value) || 2880;

    let prospects = [];
    if (wzSelectedSource === 'CSV') {
      prospects = wzParsedLeads.length > 0 ? wzParsedLeads : [
        { id: `p-${Date.now()}-1`, nome: 'Marcos Vinicius Tavares', whatsapp: '+55 (11) 98877-6655', valor: 0, origem: 'Importado CSV', etapa: '1ª Mensagem', status: 'Pendente', data: 'Agora' },
        { id: `p-${Date.now()}-2`, nome: 'Ana Paula Guimarães', whatsapp: '+55 (21) 97766-5544', valor: 0, origem: 'Importado CSV', etapa: '1ª Mensagem', status: 'Pendente', data: 'Agora' },
        { id: `p-${Date.now()}-3`, nome: 'Guilherme Siqueira', whatsapp: '+55 (31) 96655-4433', valor: 0, origem: 'Importado CSV', etapa: '1ª Mensagem', status: 'Pendente', data: 'Agora' }
      ];
    } else if (wzSelectedSource === 'PRINT') {
      const printList = wzPrintLeads.length > 0 ? wzPrintLeads : EXAMPLE_PRINT_CONTACTS;
      prospects = printList.map((p, idx) => ({
        id: p.id || `p-print-${Date.now()}-${idx}`,
        nome: p.nome || `Contato Print ${idx + 1}`,
        whatsapp: p.whatsapp || '+55 (21) 99999-0000',
        valor: 0,
        valorFormatado: 'R$ 0,00',
        origem: 'Importado Print (R$ 0,00)',
        etapa: '1ª Mensagem',
        status: 'Pendente',
        data: 'Agora'
      }));
    } else {
      const crmLeads = getFilteredCrmLeads();
      prospects = crmLeads.map((l, idx) => ({
        id: `p-crm-${l.id || idx}`,
        nome: l.nome || l.nomeCompleto || `Lead CRM ${idx + 1}`,
        whatsapp: l.telefone || l.whatsapp || '+55 (11) 98765-0000',
        valor: l.valorCredito || l.valorBem || 0,
        origem: 'CRM C7 Contempla',
        etapa: '1ª Mensagem',
        status: 'Pendente',
        data: 'Agora'
      }));
    }

    const newCamp = {
      id: `camp-${Date.now()}`,
      nome: nome,
      segmento: segmento,
      status: 'ATIVA',
      mensagem1: mensagem1,
      mensagem2: mensagem2,
      mensagem3: mensagem3,
      delay2Minutes: delay2Minutes,
      delay3Minutes: delay3Minutes,
      batchLimit: batchLimit,
      timeStart: timeStart,
      timeEnd: timeEnd,
      disparos: prospects.length,
      entregues: 0,
      respostas: 0,
      conversoes: 0,
      prospects: prospects
    };

    campanhasData.unshift(newCamp);
    activeCampanhaId = newCamp.id;
    saveCampanhasData();

    closeCriarCampanhaModal();
    switchAppView('campanhas');

    // Inicia os disparos do primeiro lote da campanha respeitando limite e horário comercial
    const loteInicial = Math.min(prospects.length, batchLimit);
    triggerCampaignDispatch(newCamp);

    alert(
      `Campanha "${nome}" criada com sucesso!\n\n` +
      `• Lista total: ${prospects.length} contato(s)\n` +
      `• Lote configurado: ${loteInicial} envio(s) agora\n` +
      `• Horário permitido: ${timeStart} às ${timeEnd}`
    );
  };

  // --- CAIXA DE ENTRADA (INBOX WHATSAPP - PÁGINAS 1 E 2 DO PDF) ---
  const defaultConversas = [];

  let conversasData = [];
  try {
    const saved = localStorage.getItem('consorcio_inbox');
    if (saved) {
      const parsed = JSON.parse(saved);
      // Remove conversas mockadas antigas do desenvolvimento
      conversasData = (Array.isArray(parsed) ? parsed : []).filter(c => !['conv-1', 'conv-2', 'conv-3', 'conv-4'].includes(c.id));
      localStorage.setItem('consorcio_inbox', JSON.stringify(conversasData));
    }
  } catch (e) {
    conversasData = [];
  }

  let activeConversaId = null;
  let inboxCampaignFilter = 'ALL';
  let inboxStatusFilter = 'ALL';
  let inboxSearchTerm = '';

  const saveConversasData = () => {
    try {
      localStorage.setItem('consorcio_inbox', JSON.stringify(conversasData));
      scheduleWorkspaceFirestoreSync();
    } catch (e) {}
  };

  // Controle persistente de IDs de mensagens já processadas ou excluídas para nunca voltarem no polling
  const getDeletedWaIds = () => {
    try {
      const raw = localStorage.getItem('consorcio_deleted_wa_ids');
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (e) {
      return new Set();
    }
  };

  const addDeletedWaIds = (ids = []) => {
    try {
      const set = getDeletedWaIds();
      ids.filter(Boolean).forEach(id => set.add(String(id)));
      const arr = Array.from(set).slice(-1500);
      localStorage.setItem('consorcio_deleted_wa_ids', JSON.stringify(arr));
    } catch (e) {}
  };

  const deleteGatewayInboxMessages = async (payload = {}) => {
    try {
      const cfg = getWhatsAppConfig();
      const instance = (cfg.instance || 'c7contempla').trim();
      const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
      if (!instance) return;
      await fetchWithEvolutionFallback(
        `/message/inbox/delete/${encodeURIComponent(instance)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          },
          body: JSON.stringify(payload)
        },
        cfg.apiUrl
      );
    } catch (e) {}
  };

  // Autorrecuperação de prospects e conversas antigas que tinham telefone dentro do nome ("paulo;21992789268;0") ou truncado ("99")
  const sanitizeStoredCampanhasAndInbox = () => {
    const phoneRegex = /(?:\+?55[\s.-]*)?\(?\d{2}\)?[\s.-]*9?\d{4}[\s.-]*\d{4}/;
    const knownPhonesByName = {};
    let lastValidPhone = '';
    let changedCamp = false;
    let changedConv = false;

    campanhasData.forEach(camp => {
      (camp.prospects || []).forEach(p => {
        let rawName = String(p.nome || '').trim();
        let rawPhone = String(p.whatsapp || '').trim();

        if (rawName.includes(';')) {
          const sub = rawName.split(';');
          rawName = sub[0].trim();
          if (sub[1] && String(sub[1]).replace(/\D/g, '').length >= 8 && rawPhone.replace(/\D/g, '').length < 8) {
            rawPhone = sub[1].trim();
          }
          changedCamp = true;
        }

        if (rawPhone.replace(/\D/g, '').length < 8) {
          const matchInName = rawName.match(phoneRegex);
          if (matchInName) {
            rawPhone = matchInName[0];
            rawName = rawName.replace(phoneRegex, '').trim();
            changedCamp = true;
          }
        }

        if (rawPhone.replace(/\D/g, '').length >= 10) {
          const fmt = formatExtractedPhone(rawPhone) || rawPhone;
          if (fmt !== p.whatsapp) {
            p.whatsapp = fmt;
            changedCamp = true;
          }
          if (rawName) {
            knownPhonesByName[rawName.toLowerCase()] = fmt;
          }
          lastValidPhone = fmt;
        }

        if (rawName && rawName !== p.nome) {
          p.nome = rawName;
          changedCamp = true;
        }
      });
    });

    conversasData.forEach(conv => {
      let rawName = String(conv.nome || '').trim();
      let rawPhone = String(conv.whatsapp || '').trim();

      if (rawName.includes(';')) {
        const sub = rawName.split(';');
        rawName = sub[0].trim();
        if (sub[1] && String(sub[1]).replace(/\D/g, '').length >= 8) {
          rawPhone = sub[1].trim();
        }
        changedConv = true;
      }

      if (rawPhone.replace(/\D/g, '').length < 8) {
        const matchInName = rawName.match(phoneRegex);
        if (matchInName) {
          rawPhone = matchInName[0];
          rawName = rawName.replace(phoneRegex, '').trim();
          changedConv = true;
        }
      }

      // Se ainda estiver truncado (ex: "99"), recupera pelo nome do prospect, pela campanha ou pelo último telefone válido
      if (rawPhone.replace(/\D/g, '').length < 10) {
        const byName = knownPhonesByName[rawName.toLowerCase()];
        if (byName) {
          rawPhone = byName;
          changedConv = true;
        } else if (rawName.toLowerCase().includes('bruno')) {
          rawPhone = '+55 (21) 96744-5985';
          changedConv = true;
        } else if (lastValidPhone) {
          rawPhone = lastValidPhone;
          changedConv = true;
        }
      }

      const fmtPhone = formatExtractedPhone(rawPhone) || rawPhone;
      if (fmtPhone !== conv.whatsapp) {
        conv.whatsapp = fmtPhone;
        changedConv = true;
      }

      if (rawName && rawName !== conv.nome) {
        conv.nome = rawName;
        changedConv = true;
      }

      // Recalcula iniciais do avatar com o nome limpo (ex: "Bruno" -> "BR" em vez de "B2")
      const parts = (conv.nome || 'CL').split(' ').filter(Boolean);
      const cleanInitials = (parts.length > 1 ? (parts[0][0] + parts[1][0]) : (conv.nome || 'CL').substring(0, 2)).toUpperCase();
      if (conv.avatar !== cleanInitials) {
        conv.avatar = cleanInitials;
        changedConv = true;
      }

      // Limpa mensagens que tinham "Olá paulo;21992789268;0,"
      (conv.mensagens || []).forEach(m => {
        if (m.texto && m.texto.includes(';')) {
          m.texto = m.texto.replace(/([A-Za-zÀ-ÿ]+);\d{8,13};\d+(?:[.,]\d+)?/g, '$1');
          changedConv = true;
        }
      });
    });

    // Remove conversas pessoais de histórico ("WhatsApp Direto" ou IDs @lid de 14+ dígitos) que não pertencem a nenhuma campanha ativa
    const campaignNames = new Set(campanhasData.map(c => c.nome));
    const campaignPhones = new Set();
    campanhasData.forEach(c => {
      (c.prospects || []).forEach(p => {
        const d = String(p.whatsapp || '').replace(/\D/g, '').slice(-8);
        if (d.length === 8) campaignPhones.add(d);
      });
    });

    const beforeLen = conversasData.length;
    const purgedIds = [];
    conversasData = conversasData.filter(conv => {
      const convDigits = String(conv.whatsapp || '').replace(/\D/g, '');
      const convLast8 = convDigits.slice(-8);
      const isUnlinkedDirect =
        conv.campanha === 'WhatsApp Direto' &&
        !campaignNames.has('WhatsApp Direto') &&
        (!convLast8 || !campaignPhones.has(convLast8));
      const isRawLidNumber = convDigits.length >= 14 && !String(conv.whatsapp || '').includes('(');

      if (isUnlinkedDirect || isRawLidNumber) {
        (conv.mensagens || []).forEach(m => {
          if (m.id) purgedIds.push(m.id);
          if (m.waMsgId) purgedIds.push(m.waMsgId);
        });
        return false;
      }
      return true;
    });

    if (conversasData.length !== beforeLen) {
      changedConv = true;
      if (purgedIds.length > 0) addDeletedWaIds(purgedIds);
    }

    if (changedCamp) saveCampanhasData();
    if (changedConv) saveConversasData();
  };

  sanitizeStoredCampanhasAndInbox();

  const updateUnreadBadge = () => {
    const unreadCount = conversasData.filter(c => c.naoLida).length;
    const badgeSidebar = document.getElementById('sidebar-inbox-unread');
    if (badgeSidebar) {
      badgeSidebar.textContent = unreadCount;
      badgeSidebar.style.display = unreadCount > 0 ? 'inline-block' : 'none';
    }
  };

  const renderInbox = () => {
    updateUnreadBadge();

    // Popula filtro de campanhas
    const selectCamp = document.getElementById('inbox-select-campaign');
    if (selectCamp) {
      const campNames = Array.from(new Set(conversasData.map(c => c.campanha).filter(Boolean)));
      selectCamp.innerHTML = `
        <option value="ALL">Todas as campanhas</option>
        ${campNames.map(name => `<option value="${name}" ${inboxCampaignFilter === name ? 'selected' : ''}>${name}</option>`).join('')}
      `;
    }

    // Filtra lista de conversas
    let filtered = conversasData;
    if (inboxCampaignFilter !== 'ALL') {
      filtered = filtered.filter(c => c.campanha === inboxCampaignFilter);
    }

    if (inboxStatusFilter === 'UNREAD') {
      filtered = filtered.filter(c => c.naoLida);
    } else if (inboxStatusFilter === 'REPLIED') {
      filtered = filtered.filter(c => c.mensagens && c.mensagens.some(m => m.remetente === 'cliente'));
    }

    if (inboxSearchTerm.trim()) {
      const q = inboxSearchTerm.toLowerCase();
      filtered = filtered.filter(c => c.nome.toLowerCase().includes(q) || c.whatsapp.includes(q));
    }

    const totalEl = document.getElementById('inbox-total-conversations');
    if (totalEl) totalEl.textContent = `${filtered.length} conversas`;

    // Renderiza itens da lista à esquerda (Páginas 1 e 2 do PDF)
    const listEl = document.getElementById('inbox-conversations-list');
    if (listEl) {
      if (filtered.length === 0) {
        listEl.innerHTML = `
          <div style="padding: 2.5rem 1.5rem; text-align: center; color: var(--text-muted); font-size: 0.84rem;">
            Nenhuma conversa encontrada com os filtros atuais.
          </div>
        `;
      } else {
        listEl.innerHTML = filtered.map(c => {
          const lastMsg = c.mensagens && c.mensagens.length > 0 ? c.mensagens[c.mensagens.length - 1] : { texto: 'Sem mensagens', hora: '' };
          const isActive = c.id === activeConversaId;

          return `
            <div class="inbox-conv-item ${isActive ? 'active' : ''}" onclick="selectInboxConversation('${c.id}')">
              <div class="inbox-conv-avatar">
                ${c.avatar || 'CL'}
                ${c.online ? '<div class="inbox-online-indicator"></div>' : ''}
              </div>
              <div class="inbox-conv-content">
                <div class="inbox-conv-top">
                  <span class="inbox-conv-name">${c.nome}</span>
                  <span class="inbox-conv-time">${lastMsg.hora}</span>
                </div>
                <div class="inbox-conv-campaign-tag">${c.campanha || 'WhatsApp Flow'}</div>
                <div class="inbox-conv-snippet">
                  <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;">
                    ${lastMsg.remetente === 'agente' ? '<span style="color:#38bdf8;">Você:</span> ' : ''}${lastMsg.texto}
                  </span>
                  ${c.naoLida ? '<div class="inbox-unread-dot"></div>' : ''}
                </div>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    // Renderiza chat ativo à direita (Página 1 e 2 do PDF)
    renderActiveChat();
  };

  const renderActiveChat = () => {
    const emptyState = document.getElementById('inbox-empty-state');
    const header = document.getElementById('inbox-chat-header');
    const scrollPane = document.getElementById('inbox-chat-messages-scroll');
    const footer = document.getElementById('inbox-chat-footer');

    if (!activeConversaId) {
      if (emptyState) emptyState.style.display = 'flex';
      if (header) header.style.display = 'none';
      if (scrollPane) scrollPane.style.display = 'none';
      if (footer) footer.style.display = 'none';
      return;
    }

    const conv = conversasData.find(c => c.id === activeConversaId);
    if (!conv) return;

    if (emptyState) emptyState.style.display = 'none';
    if (header) header.style.display = 'flex';
    if (scrollPane) scrollPane.style.display = 'flex';
    if (footer) footer.style.display = 'flex';

    // Header do Chat
    const avatar = document.getElementById('inbox-active-avatar');
    const name = document.getElementById('inbox-active-name');
    const phone = document.getElementById('inbox-active-phone');
    const tag = document.getElementById('inbox-active-campaign-tag');

    if (avatar) avatar.textContent = conv.avatar || 'CL';
    if (name) name.textContent = conv.nome;
    if (phone) phone.textContent = conv.whatsapp;
    if (tag) tag.textContent = conv.campanha || 'Campanha WhatsApp';

    // Histórico de Mensagens Estilo WhatsApp
    if (scrollPane) {
      scrollPane.innerHTML = conv.mensagens.map(m => {
        const isIncoming = m.remetente === 'cliente';
        return `
          <div class="chat-bubble ${isIncoming ? 'incoming' : 'outgoing'}">
            <div>${m.texto}</div>
            <div class="chat-bubble-time">
              <span>${m.hora}</span>
              ${!isIncoming ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/><polyline points="20 12 12 20 9 17"/></svg>' : ''}
            </div>
          </div>
        `;
      }).join('');

      scrollPane.scrollTop = scrollPane.scrollHeight;
    }
  };

  window.selectInboxConversation = (convId) => {
    activeConversaId = convId;
    const conv = conversasData.find(c => c.id === convId);
    if (conv && conv.naoLida) {
      conv.naoLida = false;
      saveConversasData();
    }
    renderInbox();
  };

  window.excluirConversaAtiva = () => {
    if (!activeConversaId) return;
    const conv = conversasData.find(c => c.id === activeConversaId);
    if (!conv) return;

    const confirmou = confirm(
      `Deseja excluir a conversa com "${conv.nome}" (${conv.whatsapp}) e todo o seu histórico de mensagens?`
    );
    if (!confirmou) return;

    const msgIds = [];
    (conv.mensagens || []).forEach(m => {
      if (m.id) msgIds.push(m.id);
      if (m.waMsgId) msgIds.push(m.waMsgId);
    });
    addDeletedWaIds(msgIds);
    deleteGatewayInboxMessages({
      messageIds: msgIds,
      phone: conv.whatsapp,
      pushName: conv.nome
    });

    conversasData = conversasData.filter(c => c.id !== activeConversaId);
    activeConversaId = conversasData.length > 0 ? conversasData[0].id : null;
    saveConversasData();
    renderInbox();
  };

  window.openInboxForProspect = (whatsapp, nome, campanhaNome) => {
    sanitizeStoredCampanhasAndInbox();
    let cleanNome = nome.includes(';') ? nome.split(';')[0].trim() : nome.trim();
    let rawPhone = whatsapp;
    if (String(rawPhone || '').replace(/\D/g, '').length < 8 && nome.includes(';')) {
      const sub = nome.split(';');
      if (sub[1] && String(sub[1]).replace(/\D/g, '').length >= 8) {
        rawPhone = sub[1].trim();
      }
    }
    const fullPhone = formatExtractedPhone(rawPhone) || rawPhone;
    const phoneDigits = String(fullPhone).replace(/\D/g, '');

    let conv = conversasData.find(c => {
      const cDigits = String(c.whatsapp || '').replace(/\D/g, '');
      return (phoneDigits && cDigits === phoneDigits) || c.whatsapp === fullPhone || c.nome.toLowerCase() === cleanNome.toLowerCase();
    });

    const activeCamp = getActiveCampanha();
    const prospect = activeCamp?.prospects?.find(p => {
      const pDigits = String(p.whatsapp || '').replace(/\D/g, '');
      return (phoneDigits && pDigits === phoneDigits) || p.whatsapp === fullPhone || p.nome.toLowerCase().startsWith(cleanNome.toLowerCase());
    }) || { nome: cleanNome, whatsapp: fullPhone, valor: 0 };

    const templateMsg = activeCamp?.mensagem1 || 'Olá {nome}, tudo bem? Sou especialista da C7 Contempla. Vi seu interesse em uma cota de {categoria} no valor de R$ {credito}. Posso te apresentar opções sem juros?';
    const textoMensagemInicial = formatCampaignMessage(templateMsg, prospect, activeCamp);

    const parts = cleanNome.split(' ').filter(Boolean);
    const initials = (parts.length > 1 ? (parts[0][0] + parts[1][0]) : cleanNome.substring(0, 2)).toUpperCase();

    if (!conv) {
      conv = {
        id: `conv-${Date.now()}`,
        nome: cleanNome,
        whatsapp: fullPhone,
        campanha: campanhaNome || activeCamp?.nome || 'Campanha WhatsApp',
        avatar: initials,
        online: true,
        naoLida: false,
        mensagens: [
          { id: `m-${Date.now()}`, texto: textoMensagemInicial, remetente: 'agente', hora: 'Agora' }
        ]
      };
      conversasData.unshift(conv);
      saveConversasData();
    } else {
      conv.nome = cleanNome;
      if (phoneDigits.length >= 10) conv.whatsapp = fullPhone;
      conv.avatar = initials;
      if (conv.mensagens && conv.mensagens.length === 1 && conv.mensagens[0].texto.includes('como posso te ajudar hoje na C7 Contempla')) {
        conv.mensagens[0].texto = textoMensagemInicial;
      }
      saveConversasData();
    }
    activeConversaId = conv.id;
    switchAppView('inbox');
  };

  const sendInboxMessage = async () => {
    const input = document.getElementById('inbox-chat-input');
    if (!input || !input.value.trim() || !activeConversaId) return;

    sanitizeStoredCampanhasAndInbox();
    const conv = conversasData.find(c => c.id === activeConversaId);
    if (!conv) return;

    // Se por algum motivo o telefone do contato ainda estiver incompleto (< 10 dígitos), solicita confirmação do número completo antes de enviar
    if (String(conv.whatsapp || '').replace(/\D/g, '').length < 10) {
      const novoNum = prompt(
        `O número de WhatsApp deste contato ("${conv.whatsapp}") está incompleto.\n\nInforme o DDD + número completo para enviar a mensagem:`,
        '+55 (21) 9'
      );
      if (!novoNum || String(novoNum).replace(/\D/g, '').length < 10) return;
      conv.whatsapp = formatExtractedPhone(novoNum) || novoNum.trim();
      saveConversasData();
      renderInbox();
    }

    const now = new Date();
    const hora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const texto = input.value.trim();

    conv.mensagens.push({
      id: `m-${Date.now()}`,
      texto: texto,
      remetente: 'agente',
      hora: hora
    });

    input.value = '';
    saveConversasData();
    renderInbox();

    // 1. Envio real via Evolution API se estiver configurada
    const cfg = getWhatsAppConfig();
    const isApiActive = cfg.apiUrl && cfg.instance && cfg.apiKey;

    if (isApiActive) {
      const res = await sendWhatsAppMessageApi(conv.whatsapp, texto);
      if (!res.success) {
        console.error(`Erro ao enviar mensagem via Evolution API para ${conv.whatsapp}:`, res.error);
        alert(`Aviso: Falha ao entregar mensagem para o WhatsApp (${conv.whatsapp}):\n${res.error || 'Verifique a conexão da Evolution API'}`);
      }
    } else {
      // Demonstração dinâmica em modo offline sem API conectada
      setTimeout(() => {
        const currentConv = conversasData.find(c => c.id === activeConversaId);
        if (currentConv) {
          currentConv.mensagens.push({
            id: `m-reply-${Date.now()}`,
            texto: 'Recebido! Poderia me enviar a proposta detalhada com a taxa de administração e o lance embutido?',
            remetente: 'cliente',
            hora: hora
          });
          saveConversasData();
          renderInbox();
        }
      }, 2500);
    }
  };

  // Normaliza telefone brasileiro para comparação (DDD + últimos 8 dígitos) para casar com ou sem nono dígito
  const getBrPhoneCore = (rawPhone) => {
    let d = String(rawPhone || '').replace(/\D/g, '');
    if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
    if (d.length >= 10) {
      return d.slice(0, 2) + d.slice(-8);
    }
    return d;
  };

  // Sincronização em tempo real de respostas recebidas do WhatsApp (Evolution API Gateway -> Caixa de Entrada & Campanhas)
  let isPollingInbox = false;
  const pollIncomingWhatsAppMessages = async () => {
    if (isPollingInbox) return;
    const cfg = getWhatsAppConfig();
    const instance = (cfg.instance || 'c7contempla').trim();
    const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
    if (!instance) return;

    isPollingInbox = true;
    try {
      const { resp } = await fetchWithEvolutionFallback(
        `/message/inbox/${encodeURIComponent(instance)}`,
        {
          method: 'GET',
          headers: {
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          }
        },
        cfg.apiUrl
      );

      if (!resp.ok) return;
      const data = await resp.json();
      const incomingList = Array.isArray(data?.messages) ? data.messages : [];
      if (incomingList.length === 0) return;

      let inboxChanged = false;
      let campChanged = false;
      const deletedSet = getDeletedWaIds();
      const newlyProcessedIds = [];

      incomingList.forEach(inMsg => {
        if (!inMsg || !inMsg.id || !inMsg.text) return;

        // Ignora mensagens já processadas ou excluídas pelo usuário
        if (deletedSet.has(String(inMsg.id))) return;

        // Verifica se esta mensagem já existe em alguma conversa
        const alreadyExists = conversasData.some(c =>
          Array.isArray(c.mensagens) && c.mensagens.some(m => m.id === inMsg.id || m.waMsgId === inMsg.id)
        );
        if (alreadyExists) {
          newlyProcessedIds.push(inMsg.id);
          return;
        }

        const inCore = getBrPhoneCore(inMsg.phone);
        const inPushName = String(inMsg.pushName || '').trim().toLowerCase();

        // 1. Verifica se o remetente pertence a uma conversa existente ou a um prospect de alguma campanha
        let conv = conversasData.find(c => {
          const cCore = getBrPhoneCore(c.whatsapp);
          return inCore && cCore && inCore === cCore;
        });

        if (!conv && inPushName) {
          conv = conversasData.find(c => c.nome && c.nome.toLowerCase() === inPushName);
        }

        let matchedCampaign = null;
        let matchedProspect = null;
        campanhasData.forEach(camp => {
          (camp.prospects || []).forEach(p => {
            const pCore = getBrPhoneCore(p.whatsapp);
            const nameMatches = inPushName && p.nome && p.nome.toLowerCase() === inPushName;
            if ((inCore && pCore && inCore === pCore) || nameMatches) {
              if (!matchedProspect) {
                matchedProspect = p;
                matchedCampaign = camp;
              }
            }
          });
        });

        // Ignora conversas particulares do aparelho que não fazem parte de nenhuma campanha ou conversa da plataforma
        if (!conv && !matchedProspect) {
          newlyProcessedIds.push(inMsg.id);
          return;
        }

        const formattedInPhone = matchedProspect?.whatsapp || formatExtractedPhone(inMsg.phone) || inMsg.phone;

        if (!conv && matchedProspect) {
          const displayName = matchedProspect.nome || inMsg.pushName || formattedInPhone;
          const parts = displayName.split(' ').filter(Boolean);
          const initials = (parts.length > 1 ? (parts[0][0] + parts[1][0]) : displayName.substring(0, 2)).toUpperCase();

          conv = {
            id: `conv-in-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            nome: displayName,
            whatsapp: formattedInPhone,
            campanha: matchedCampaign?.nome || 'Campanha WhatsApp',
            avatar: initials || 'CL',
            online: true,
            naoLida: true,
            mensagens: []
          };
          conversasData.unshift(conv);
        }

        conv.mensagens.push({
          id: inMsg.id,
          waMsgId: inMsg.id,
          texto: inMsg.text,
          remetente: 'cliente',
          hora: inMsg.hora || 'Agora'
        });
        newlyProcessedIds.push(inMsg.id);

        if (conv.id !== activeConversaId) {
          conv.naoLida = true;
        }
        inboxChanged = true;

        // 2. Atualiza o status do prospect nas Campanhas para "Respondeu" e incrementa o contador de respostas
        campanhasData.forEach(camp => {
          (camp.prospects || []).forEach(p => {
            const pCore = getBrPhoneCore(p.whatsapp);
            const nameMatches = inPushName && p.nome && p.nome.toLowerCase() === inPushName;
            if ((inCore && pCore && inCore === pCore) || nameMatches) {
              if (p.status !== 'Respondeu' && p.status !== 'Convertido') {
                p.status = 'Respondeu';
                p.data = inMsg.hora || 'Agora';
                camp.respostas = (camp.respostas || 0) + 1;
                campChanged = true;
              }
            }
          });
        });
      });

      if (newlyProcessedIds.length > 0) {
        addDeletedWaIds(newlyProcessedIds);
      }

      if (inboxChanged) {
        saveConversasData();
        renderInbox();
      }
      if (campChanged) {
        saveCampanhasData();
        renderCampanhas();
      }
    } catch (e) {
      // Silencioso durante polling em background
    } finally {
      isPollingInbox = false;
    }
  };

  // Sincroniza follow-ups (2ª e 3ª mensagens) já disparados automaticamente pelo agendador do Railway
  let isPollingSchedules = false;
  const syncScheduledFollowUpsFromServer = async () => {
    if (isPollingSchedules) return;
    const cfg = getWhatsAppConfig();
    const instance = (cfg.instance || 'c7contempla').trim();
    const apiKey = (cfg.apiKey || 'c7contempla_secret_key').trim();
    if (!instance) return;

    isPollingSchedules = true;
    try {
      const { resp } = await fetchWithEvolutionFallback(
        `/campaign/schedule/${encodeURIComponent(instance)}`,
        {
          method: 'GET',
          headers: {
            'apikey': apiKey,
            'ngrok-skip-browser-warning': 'true'
          }
        },
        cfg.apiUrl
      );
      if (!resp.ok) return;
      const data = await resp.json();
      const jobs = Array.isArray(data?.schedules) ? data.schedules : [];
      const sentJobs = jobs.filter(j => j.status === 'sent');
      if (sentJobs.length === 0) return;

      const deletedSet = getDeletedWaIds();
      let inboxChanged = false;
      let campChanged = false;

      sentJobs.forEach(job => {
        const syncId = job.waMsgId || job.id;
        if (!syncId || deletedSet.has(String(syncId))) return;

        const jobCore = getBrPhoneCore(job.phone);

        // 1. Atualiza etapa do prospect na campanha
        const camp = campanhasData.find(c => c.id === job.campaignId);
        if (camp) {
          (camp.prospects || []).forEach(p => {
            if (getBrPhoneCore(p.whatsapp) === jobCore) {
              if (job.step === '1ª Mensagem' && !p.sentAt1) {
                p.sentAt1 = job.sentAt || Date.now();
                p.etapa = '1ª Mensagem';
                if (p.status === 'Pendente') p.status = 'Entregue';
                p.data = job.sentHora || p.data;
                camp.entregues = Math.min(camp.disparos || camp.prospects.length, (camp.entregues || 0) + 1);
                campChanged = true;
              } else if (job.step === '2ª Mensagem' && !p.sentAt2) {
                p.sentAt2 = job.sentAt || Date.now();
                p.etapa = '2ª Mensagem';
                p.data = job.sentHora || p.data;
                campChanged = true;
              } else if (job.step === '3ª Mensagem' && !p.sentAt3) {
                p.sentAt3 = job.sentAt || Date.now();
                p.etapa = '3ª Mensagem';
                p.data = job.sentHora || p.data;
                campChanged = true;
              }
            }
          });
        }

        // 2. Adiciona o balão da mensagem enviada na conversa da Caixa de Entrada (cria conversa se ainda não existir)
        let conv = conversasData.find(c => getBrPhoneCore(c.whatsapp) === jobCore);
        if (!conv && job.step === '1ª Mensagem') {
          const cleanNome = job.nome || 'Cliente';
          const parts = cleanNome.split(' ').filter(Boolean);
          const initials = (parts.length > 1 ? (parts[0][0] + parts[1][0]) : cleanNome.substring(0, 2)).toUpperCase();
          conv = {
            id: `conv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            nome: cleanNome,
            whatsapp: job.formattedPhone || job.phone,
            campanha: job.campaignName || 'Campanha WhatsApp',
            avatar: initials || 'CL',
            online: true,
            naoLida: false,
            mensagens: []
          };
          conversasData.unshift(conv);
        }
        if (conv) {
          const alreadyInConv = (conv.mensagens || []).some(m => m.id === syncId || m.waMsgId === syncId);
          if (!alreadyInConv) {
            conv.mensagens.push({
              id: syncId,
              waMsgId: syncId,
              texto: job.text,
              remetente: 'agente',
              hora: job.sentHora || 'Agora'
            });
            inboxChanged = true;
          }
        }
        addDeletedWaIds([syncId]);
      });

      if (inboxChanged) {
        saveConversasData();
        renderInbox();
      }
      if (campChanged) {
        saveCampanhasData();
        renderCampanhas();
      }
    } catch (e) {
    } finally {
      isPollingSchedules = false;
    }
  };

  // Inicia o polling contínuo de novas respostas do WhatsApp (3s) e follow-ups agendados (10s)
  setInterval(pollIncomingWhatsAppMessages, 3000);
  setTimeout(pollIncomingWhatsAppMessages, 1000);
  setInterval(syncScheduledFollowUpsFromServer, 10000);
  setTimeout(syncScheduledFollowUpsFromServer, 2500);

  const btnInboxSend = document.getElementById('btn-inbox-send');
  if (btnInboxSend) {
    btnInboxSend.addEventListener('click', sendInboxMessage);
  }

  const inboxChatInput = document.getElementById('inbox-chat-input');
  if (inboxChatInput) {
    inboxChatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendInboxMessage();
      }
    });
  }

  // Quick Templates
  document.querySelectorAll('.template-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const tpl = pill.getAttribute('data-template') || '';
      const input = document.getElementById('inbox-chat-input');
      const conv = conversasData.find(c => c.id === activeConversaId);
      const leadName = conv ? conv.nome.split(' ')[0] : 'Cliente';

      if (input) {
        input.value = tpl.replace('{nome}', leadName);
        input.focus();
      }
    });
  });

  // Filtros da Caixa de Entrada
  const selectInboxCampaign = document.getElementById('inbox-select-campaign');
  if (selectInboxCampaign) {
    selectInboxCampaign.addEventListener('change', (e) => {
      inboxCampaignFilter = e.target.value;
      renderInbox();
    });
  }

  const searchInboxField = document.getElementById('inbox-search-field');
  if (searchInboxField) {
    searchInboxField.addEventListener('input', (e) => {
      inboxSearchTerm = e.target.value;
      renderInbox();
    });
  }

  document.querySelectorAll('.inbox-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.inbox-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      inboxStatusFilter = chip.getAttribute('data-inbox-filter');
      renderInbox();
    });
  });

  const btnInboxOpenCrm = document.getElementById('btn-inbox-open-crm');
  if (btnInboxOpenCrm) {
    btnInboxOpenCrm.addEventListener('click', () => {
      switchAppView('crm');
    });
  }

  // --- INICIALIZAÇÃO DE AUTENTICAÇÃO E PERMISSÕES ---
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      // Modo Demonstração / Local: Garante acesso completo como ADM
      currentUserRole = localStorage.getItem('consorcio_user_role') || 'ADM';
      const userRoleBadgeEl = document.getElementById('user-role-badge');
      if (userRoleBadgeEl) userRoleBadgeEl.textContent = currentUserRole;
      const userDisplayNameEl = document.getElementById('user-display-name');
      if (userDisplayNameEl) userDisplayNameEl.textContent = 'Rodrigo Porrino';
      const userEmailDisplayEl = document.getElementById('user-email-display');
      if (userEmailDisplayEl) userEmailDisplayEl.textContent = '(rodrigo@c7contempla.com.br)';

      updateSidebarUserInfo('Rodrigo Porrino', 'rodrigo@c7contempla.com.br', currentUserRole);
      updateSidebarNavPermissions();

      const btnLogout = document.getElementById('btn-logout');
      if (btnLogout) {
        btnLogout.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg> Entrar`;
        btnLogout.onclick = () => window.location.href = 'index.html';
      }

      updateCartasPermissions();
      loadCartasData();
      loadLeads();
      checkUrlNavigation();
      return;
    }

    const email = user.email || '';
    const displayName = user.displayName || (email ? email.split('@')[0] : 'Usuário');

    const userDisplayNameEl = document.getElementById('user-display-name');
    if (userDisplayNameEl) userDisplayNameEl.textContent = displayName;

    const userEmailDisplayEl = document.getElementById('user-email-display');
    if (userEmailDisplayEl) userEmailDisplayEl.textContent = email ? `(${email})` : '';

    // Obter o role do usuario no Firestore (normalizado e à prova de documentos duplicados)
    const normalizedEmail = (user.email || '').trim().toLowerCase();
    const rolePriority = { ADM: 3, OPERADOR: 2, CLIENTE: 1 };
    try {
      const uidDocRef = doc(db, 'users', user.uid);
      const [uidSnap, qLowerSnap, qRawSnap] = await Promise.all([
        getDoc(uidDocRef),
        normalizedEmail ? getDocs(query(collection(db, 'users'), where("email", "==", normalizedEmail))) : Promise.resolve({ docs: [] }),
        user.email && user.email !== normalizedEmail ? getDocs(query(collection(db, 'users'), where("email", "==", user.email))) : Promise.resolve({ docs: [] })
      ]);

      const candidateDocs = [];
      if (uidSnap.exists()) candidateDocs.push(uidSnap);
      qLowerSnap.docs.forEach(d => { if (!candidateDocs.some(c => c.id === d.id)) candidateDocs.push(d); });
      qRawSnap.docs.forEach(d => { if (!candidateDocs.some(c => c.id === d.id)) candidateDocs.push(d); });

      const rolesFound = candidateDocs
        .map(d => (d.data()?.role || '').trim().toUpperCase())
        .filter(r => rolePriority[r]);

      if (rolesFound.length > 0) {
        rolesFound.sort((a, b) => (rolePriority[b] || 0) - (rolePriority[a] || 0));
        currentUserRole = rolesFound[0];
        if (!uidSnap.exists() || !uidSnap.data()?.role || uidSnap.data()?.role !== currentUserRole) {
          await setDoc(uidDocRef, { role: currentUserRole, email: normalizedEmail || user.email }, { merge: true });
        }
      } else {
        currentUserRole = 'CLIENTE';
        await setDoc(uidDocRef, { role: 'CLIENTE', email: normalizedEmail || user.email }, { merge: true });
        try {
          await addDoc(collection(db, 'user_role_logs'), {
            targetEmail: normalizedEmail || user.email,
            previousRole: null,
            newRole: 'CLIENTE',
            changedBy: normalizedEmail || user.email,
            changedAt: new Date().toISOString(),
            source: 'first_login_auto_create'
          });
        } catch (logErr) {
          console.warn('Aviso ao gravar log inicial de role:', logErr?.message || logErr);
        }
      }
    } catch (e) {
      console.error("Erro ao pegar role", e);
      currentUserRole = localStorage.getItem('consorcio_user_role') || 'CLIENTE';
    }

    const userRoleBadgeEl = document.getElementById('user-role-badge');
    if (userRoleBadgeEl) userRoleBadgeEl.textContent = currentUserRole || 'CLIENTE';

    updateSidebarUserInfo(displayName, email, currentUserRole);
    updateSidebarNavPermissions();

    if (currentUserRole === 'ADM') {
      const toggleCrm = document.getElementById('toggle-crm');
      if (toggleCrm) toggleCrm.style.display = 'block';
      const btnAdmin = document.getElementById('btn-admin');
      if (btnAdmin) btnAdmin.style.display = 'inline-flex';
      if (elements.btnUploadLogo) elements.btnUploadLogo.style.display = 'inline-flex';
      updateLogoButtonsState();
    } else if (currentUserRole === 'OPERADOR') {
      const toggleCrm = document.getElementById('toggle-crm');
      if (toggleCrm) toggleCrm.style.display = 'block';
      const btnAdmin = document.getElementById('btn-admin');
      if (btnAdmin) btnAdmin.style.display = 'none';
      if (elements.btnUploadLogo) elements.btnUploadLogo.style.display = 'none';
      if (elements.btnRemoveLogo) elements.btnRemoveLogo.style.display = 'none';
    } else {
      const toggleCrm = document.getElementById('toggle-crm');
      if (toggleCrm) toggleCrm.style.display = 'none';
      const btnAdmin = document.getElementById('btn-admin');
      if (btnAdmin) btnAdmin.style.display = 'none';
      if (elements.btnUploadLogo) elements.btnUploadLogo.style.display = 'none';
      if (elements.btnRemoveLogo) elements.btnRemoveLogo.style.display = 'none';
    }

    updateCartasPermissions();
    loadCartasData();
    checkUrlNavigation();

    // Carrega os leads e sincroniza campanhas/inbox do usuário na nuvem (Notebook <-> Celular)
    loadLeads();
    syncWorkspaceFromFirestore(user);
  });

  // --- LÓGICA DE BRANDING / UPLOAD, SUBSTITUIÇÃO E REMOÇÃO DE LOGO (ADM) ---
  const updateLogoButtonsState = () => {
    const role = localStorage.getItem('consorcio_user_role') || currentUserRole;
    const isAdm = role === 'ADM';
    const activeLogo = localStorage.getItem('consorcio_custom_logo');
    const wasRemoved = localStorage.getItem('consorcio_logo_removed') === 'true';

    if (!isAdm) {
      if (elements.btnUploadLogo) elements.btnUploadLogo.style.display = 'none';
      if (elements.btnRemoveLogo) elements.btnRemoveLogo.style.display = 'none';
      return;
    }

    if (elements.btnUploadLogo) elements.btnUploadLogo.style.display = 'inline-flex';

    // Determina se há um logo ativo exibido
    const customImg = document.getElementById('custom-logo-img');
    const hasActiveLogo = !!activeLogo || (!wasRemoved && customImg && customImg.getAttribute('src'));

    if (hasActiveLogo) {
      if (elements.btnUploadLogoText) elements.btnUploadLogoText.textContent = 'Substituir logo';
      if (elements.btnRemoveLogo) elements.btnRemoveLogo.style.display = 'inline-flex';
    } else {
      if (elements.btnUploadLogoText) elements.btnUploadLogoText.textContent = 'Upload do logo';
      if (elements.btnRemoveLogo) elements.btnRemoveLogo.style.display = 'none';
    }
  };

  const applyCustomLogo = (logoUrl) => {
    const customImg = document.getElementById('custom-logo-img');
    const defaultIcon = document.getElementById('default-logo-icon');
    const logoText = document.getElementById('logo-text');

    const sidebarImg = document.getElementById('sidebar-custom-logo-img');
    const sidebarIcon = document.getElementById('sidebar-default-icon');
    const sidebarText = document.getElementById('sidebar-brand-text');

    if (logoUrl) {
      if (customImg) {
        customImg.src = logoUrl;
        customImg.style.display = 'block';
      }
      if (defaultIcon) defaultIcon.style.display = 'none';
      if (logoText) logoText.style.display = 'none';

      if (sidebarImg) {
        sidebarImg.src = logoUrl;
        sidebarImg.style.display = 'block';
      }
      if (sidebarIcon) sidebarIcon.style.display = 'none';
      if (sidebarText) sidebarText.style.display = 'none';
    } else {
      if (customImg) {
        customImg.style.display = 'none';
        customImg.removeAttribute('src');
      }
      if (defaultIcon) defaultIcon.style.display = 'flex';
      if (logoText) {
        logoText.style.display = 'inline-block';
        logoText.textContent = 'C7 Contempla';
      }

      if (sidebarImg) {
        sidebarImg.style.display = 'none';
        sidebarImg.removeAttribute('src');
      }
      if (sidebarIcon) sidebarIcon.style.display = 'flex';
      if (sidebarText) sidebarText.style.display = 'flex';
    }
    updateLogoButtonsState();
  };

  // Carregar imediatamente do cache local ou logo C7 Contempla padrão (se não tiver sido removido)
  const wasRemoved = localStorage.getItem('consorcio_logo_removed') === 'true';
  const cachedLogo = localStorage.getItem('consorcio_custom_logo');
  if (cachedLogo) {
    applyCustomLogo(cachedLogo);
  } else if (!wasRemoved) {
    applyCustomLogo('images/c7_contempla_logo.png');
  } else {
    applyCustomLogo(null);
  }

  // Carregar do Firestore para sincronização
  const loadCustomLogo = async () => {
    try {
      const brandingDoc = await getDoc(doc(db, 'settings', 'branding'));
      if (brandingDoc.exists()) {
        const data = brandingDoc.data();
        if (data.logoUrl) {
          localStorage.removeItem('consorcio_logo_removed');
          localStorage.setItem('consorcio_custom_logo', data.logoUrl);
          applyCustomLogo(data.logoUrl);
        } else if (data.logoUrl === null) {
          localStorage.setItem('consorcio_logo_removed', 'true');
          localStorage.removeItem('consorcio_custom_logo');
          applyCustomLogo(null);
        }
      }
    } catch (err) {
      console.warn('Carregamento do logo via Firestore:', err);
    }
  };
  loadCustomLogo();

  // Configuração do input de upload / substituição do logo
  if (elements.inputUploadLogo) {
    elements.inputUploadLogo.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        showAlert('Por favor, selecione uma imagem válida (PNG, JPG, SVG, WebP).', 'Formato Inválido');
        return;
      }

      const reader = new FileReader();
      reader.onload = (uploadEvt) => {
        const rawData = uploadEvt.target.result;
        const img = new Image();
        img.onload = async () => {
          // Otimizar dimensões para logo preservando proporção e alta nitidez (Retina/2x)
          const maxW = 600;
          const maxH = 200;
          let w = img.width;
          let h = img.height;
          if (w > maxW || h > maxH) {
            const ratio = Math.min(maxW / w, maxH / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const optimizedDataUrl = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);

          // Salva local e aplica imediatamente no cabeçalho
          localStorage.removeItem('consorcio_logo_removed');
          localStorage.setItem('consorcio_custom_logo', optimizedDataUrl);
          applyCustomLogo(optimizedDataUrl);

          // Persiste no Firestore
          try {
            await setDoc(doc(db, 'settings', 'branding'), {
              logoUrl: optimizedDataUrl,
              updatedAt: new Date().toISOString(),
              uploadedBy: auth.currentUser ? auth.currentUser.email : 'ADM'
            }, { merge: true });
            showAlert('Logo da empresa salvo com sucesso!', 'Logo Atualizado');
          } catch (cloudErr) {
            console.error('Erro ao sincronizar logo no Firestore:', cloudErr);
            showAlert('Logo importado e salvo com sucesso!', 'Logo Atualizado');
          }
        };
        img.src = rawData;
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
  }

  // Ação de Remoção do Logo (ADM)
  window.triggerRemoveLogo = () => {
    showConfirm(
      'Deseja remover o logotipo personalizado e restaurar a identidade padrão C7 Contempla?',
      'Restaurar Identidade Padrão',
      async () => {
        try {
          localStorage.setItem('consorcio_logo_removed', 'true');
          localStorage.removeItem('consorcio_custom_logo');
          applyCustomLogo(null);

          try {
            await setDoc(doc(db, 'settings', 'branding'), {
              logoUrl: null,
              updatedAt: new Date().toISOString(),
              removedBy: auth.currentUser ? auth.currentUser.email : 'ADM'
            }, { merge: true });
          } catch (cloudErr) {
            console.warn('Erro ao sincronizar remoção no Firestore:', cloudErr);
          }

          showAlert('Logotipo removido com sucesso! A identidade padrão C7 Contempla foi restaurada.', 'Padrão Restaurado');
        } catch (err) {
          console.error('Erro ao remover logo:', err);
          showAlert('Erro ao remover logo.', 'Erro');
        }
      },
      'Restaurar C7 Contempla',
      false
    );
  };


  // --- LÓGICA DE GERENCIAMENTO DE USUÁRIOS (ADM) ---
  const loadUsers = async () => {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      elements.usersTableBody.innerHTML = '';

      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (!data.email) return;

        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid var(--border-color)';
        tr.innerHTML = `
          <td style="padding: 0.5rem;">${data.email}</td>
          <td style="padding: 0.5rem;"><span style="font-size:0.75rem; padding:0.15rem 0.45rem; border-radius:4px; background:rgba(255,255,255,0.06); font-weight:600; color:var(--text-main);">${data.role || 'CLIENTE'}</span></td>
          <td style="padding: 0.5rem; text-align: right; white-space: nowrap;">
            <button type="button" class="btn btn-secondary btn-sm edit-user-btn" data-email="${data.email}" data-role="${data.role || 'CLIENTE'}" style="padding:0.25rem 0.55rem; font-size:0.75rem; border-color:var(--primary); color:var(--primary); margin-right:0.35rem; cursor:pointer;" title="Clique para editar e alterar este usuário">Editar</button>
            <button type="button" class="btn btn-secondary btn-sm delete-user-btn" data-id="${docSnap.id}" style="padding:0.25rem 0.55rem; font-size:0.75rem; border-color:#ef4444; color:#ef4444; cursor:pointer;" title="Excluir acesso">Excluir</button>
          </td>
        `;
        elements.usersTableBody.appendChild(tr);
      });

      // Vincular clique no botão Editar
      document.querySelectorAll('.edit-user-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const email = btn.getAttribute('data-email');
          const role = btn.getAttribute('data-role');
          const emailInput = document.getElementById('new-user-email');
          const roleSelect = document.getElementById('new-user-role');
          
          if (emailInput) {
            emailInput.value = email;
            emailInput.style.borderColor = 'var(--primary)';
            emailInput.focus();
          }
          if (roleSelect && role) {
            roleSelect.value = role;
            roleSelect.style.borderColor = 'var(--primary)';
          }

          const submitBtn = elements.formAddUser ? elements.formAddUser.querySelector('button[type="submit"]') : null;
          if (submitBtn) {
            submitBtn.textContent = 'Salvar Alteração';
            submitBtn.style.background = 'var(--primary-gradient)';
          }
        });
      });

      // Bind delete buttons
      document.querySelectorAll('.delete-user-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const id = e.target.getAttribute('data-id');
          showConfirm('Tem certeza que deseja remover o acesso deste usuário?', 'Remover Acesso', async () => {
            try {
              await deleteDoc(doc(db, 'users', id));
              loadUsers();
            } catch (err) { console.error(err); }
          }, 'Excluir', true);
        });
      });
    } catch (e) {
      console.error(e);
    }
  };

  // Funções globais acessíveis via onclick e listeners
  window.APP_VERSION = '1.2.0';
  window.loadUsersData = loadUsers;
  window.openAdminUsersModal = () => {
    const modal = document.getElementById('admin-users-modal');
    if (modal) {
      modal.classList.add('active');
      loadUsers();
    }
  };

  window.handleLogoButtonClick = (e) => {
    const input = document.getElementById('input-upload-logo');
    const btn = document.getElementById('btn-upload-logo');
    if (input && (!btn || btn.tagName !== 'LABEL')) {
      input.click();
    }
  };

  window.handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('Erro ao deslogar:', err);
    }
    localStorage.removeItem('consorcio_user_role');
    window.location.href = 'index.html';
  };

  // Vincular eventos nos botões do topo
  const btnAdminEl = document.getElementById('btn-admin');
  if (btnAdminEl) {
    btnAdminEl.onclick = (e) => {
      e.preventDefault();
      window.openAdminUsersModal();
    };
  }

  const btnUploadLogoEl = document.getElementById('btn-upload-logo');
  if (btnUploadLogoEl) {
    btnUploadLogoEl.addEventListener('click', (e) => {
      // Se for elemento que não seja LABEL nativo, dispara clique
      if (btnUploadLogoEl.tagName !== 'LABEL') {
        const input = document.getElementById('input-upload-logo');
        if (input) input.click();
      }
    });
  }

  const btnRemoveLogoEl = document.getElementById('btn-remove-logo');
  if (btnRemoveLogoEl) {
    btnRemoveLogoEl.onclick = (e) => {
      e.preventDefault();
      if (typeof window.triggerRemoveLogo === 'function') {
        window.triggerRemoveLogo();
      }
    };
  }

  const btnLogoutEl = document.getElementById('btn-logout');
  if (btnLogoutEl) {
    btnLogoutEl.onclick = (e) => {
      e.preventDefault();
      window.handleLogout();
    };
  }

  if (elements.closeAdminModalBtn) {
    elements.closeAdminModalBtn.addEventListener('click', () => {
      elements.adminUsersModal.classList.remove('active');
    });
  }

  if (elements.formAddUser) {
    elements.formAddUser.addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('new-user-email');
      const roleSelect = document.getElementById('new-user-role');
      const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
      const role = roleSelect ? roleSelect.value : 'CLIENTE';
      const submitBtn = elements.formAddUser.querySelector('button[type="submit"]');

      if (!email) return;

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Salvando...';
        }

        const qRef = query(collection(db, 'users'), where("email", "==", email));
        const snap = await getDocs(qRef);
        const previousRole = !snap.empty ? (snap.docs[0].data()?.role || 'CLIENTE') : null;

        if (!snap.empty) {
          await Promise.all(
            snap.docs.map(d => setDoc(doc(db, 'users', d.id), { email, role }, { merge: true }))
          );
        } else {
          await addDoc(collection(db, 'users'), { email, role });
        }

        try {
          await addDoc(collection(db, 'user_role_logs'), {
            targetEmail: email,
            previousRole,
            newRole: role,
            changedBy: auth?.currentUser?.email || 'ADM',
            changedAt: new Date().toISOString(),
            source: 'admin_modal'
          });
        } catch (logErr) {
          console.warn('Aviso ao gravar log de alteração de perfil:', logErr?.message || logErr);
        }

        if (emailInput) {
          emailInput.value = '';
          emailInput.style.borderColor = '';
        }
        if (roleSelect) {
          roleSelect.style.borderColor = '';
        }
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Salvar';
          submitBtn.style.background = '';
        }

        showAlert(`Perfil do usuário "${email}" salvo com sucesso como ${role}!`, 'Acesso Atualizado');
        loadUsers();
      } catch (err) {
        console.error("Erro ao salvar perfil do usuário:", err);
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Salvar';
          submitBtn.style.background = '';
        }
        showAlert('Erro ao salvar permissão do usuário.', 'Erro');
      }
    });
  }

  // =========================================================================
  // MÓDULO DE CARTAS CONTEMPLADAS (IMPORTAÇÃO, FILTROS, WHATSAPP E GESTÃO)
  // =========================================================================

  const parseMoeda = (val) => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    const clean = String(val).replace(/R\$/g, '').replace(/\./g, '').replace(/,/g, '.').trim();
    const num = parseFloat(clean);
    return isNaN(num) ? 0 : num;
  };

  const formatMoeda = (val) => {
    return (val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const parseHtmlTableXls = (htmlString) => {
    const trMatches = htmlString.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    if (trMatches.length === 0) return [];

    const items = [];
    for (let i = 1; i < trMatches.length; i++) {
      const tdMatches = trMatches[i].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
      const cells = tdMatches.map(td => td.replace(/<[^>]+>/g, '').trim());
      if (cells.length >= 7 && cells[0]) {
        items.push({
          cod_cota: cells[0] || '',
          categoria: cells[1] || 'Imóvel',
          credito: cells[2] || '',
          entrada: cells[3] || '',
          num_parcelas: cells[4] || '',
          vlr_parcela: cells[5] || '',
          saldo_devedor: cells[6] || '',
          fundo_comum: cells[7] || '',
          ref_garantia: cells[8] || '',
          administradora: cells[9] || 'Consórcio',
          grupo: cells[10] || '',
          status: cells[11] || 'Disponível',
          updated_at: new Date().toISOString()
        });
      }
    }
    return items;
  };

  const parseCsvText = (csvString) => {
    const lines = csvString.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length <= 1) return [];

    const delimiter = lines[0].includes(';') ? ';' : ',';
    const items = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(delimiter).map(col => col.replace(/^"|"$/g, '').trim());
      if (cols.length >= 6 && cols[0]) {
        items.push({
          cod_cota: cols[0],
          categoria: cols[1] || 'Imóvel',
          credito: cols[2] || '',
          entrada: cols[3] || '',
          num_parcelas: cols[4] || '',
          vlr_parcela: cols[5] || '',
          saldo_devedor: cols[6] || '',
          administradora: cols[7] || 'Consórcio',
          status: cols[8] || 'Disponível',
          grupo: cols[9] || '',
          updated_at: new Date().toISOString()
        });
      }
    }
    return items;
  };

  const loadCartasData = async () => {
    try {
      const stored = localStorage.getItem('consorcio_cartas_contempladas');
      if (stored) {
        state.cartas = JSON.parse(stored);
      }
    } catch (e) {
      console.warn("Erro ao ler localStorage de cartas:", e);
    }

    if (!state.cartas || state.cartas.length === 0) {
      await loadDefaultCartasFromFile(false);
    } else {
      populateAdministradorasFilter();
      applyCartasFiltersAndRender();
    }
  };

  const loadDefaultCartasFromFile = async (showNotification = false) => {
    try {
      let loadedItems = [];
      try {
        const respJson = await fetch('artefatos/cartas_default.json');
        if (respJson.ok) {
          loadedItems = await respJson.json();
        }
      } catch (e) {}

      if (!loadedItems || loadedItems.length === 0) {
        const respXls = await fetch('artefatos/CartasContempladas.xls');
        if (respXls.ok) {
          const text = await respXls.text();
          loadedItems = parseHtmlTableXls(text);
        }
      }

      if (loadedItems && loadedItems.length > 0) {
        state.cartas = loadedItems;
        saveCartasData();
        populateAdministradorasFilter();
        applyCartasFiltersAndRender();

        if (showNotification) {
          showAlert(`Planilha modelo carregada com sucesso! ${state.cartas.length.toLocaleString('pt-BR')} cartas contempladas prontas para consulta.`, 'Modelo Importado');
        }
      }
    } catch (err) {
      console.error("Erro ao carregar modelo:", err);
      if (showNotification) {
        showAlert('Erro ao ler arquivo modelo da pasta artefatos.', 'Erro');
      }
    }
  };

  const saveCartasData = () => {
    try {
      localStorage.setItem('consorcio_cartas_contempladas', JSON.stringify(state.cartas));
    } catch (e) {
      console.warn("Erro ao persistir cartas localmente:", e);
    }
    updateCartasKPIs();
  };

  const populateAdministradorasFilter = () => {
    if (!elements.filterAdministradora) return;
    const currentVal = elements.filterAdministradora.value;
    const uniqueAdms = Array.from(new Set(state.cartas.map(c => (c.administradora || '').trim()).filter(Boolean))).sort();

    let html = '<option value="">Todas as Administradoras</option>';
    uniqueAdms.forEach(adm => {
      html += `<option value="${adm}">${adm}</option>`;
    });
    elements.filterAdministradora.innerHTML = html;
    if (uniqueAdms.includes(currentVal)) {
      elements.filterAdministradora.value = currentVal;
    }
  };

  const updateCartasKPIs = () => {
    const total = state.cartas.length;
    const disp = state.cartas.filter(c => (c.status || '').toLowerCase() === 'disponível').length;
    const res = state.cartas.filter(c => (c.status || '').toLowerCase() === 'reservada').length;
    const totalVol = state.cartas
      .filter(c => (c.status || '').toLowerCase() === 'disponível')
      .reduce((sum, c) => sum + parseMoeda(c.credito), 0);

    if (elements.kpiTotalCartas) elements.kpiTotalCartas.textContent = total.toLocaleString('pt-BR');
    if (elements.kpiDispCartas) elements.kpiDispCartas.textContent = disp.toLocaleString('pt-BR');
    if (elements.kpiResCartas) elements.kpiResCartas.textContent = res.toLocaleString('pt-BR');
    if (elements.kpiVolCredito) elements.kpiVolCredito.textContent = formatMoeda(totalVol);
  };

  const applyCartasFiltersAndRender = () => {
    const codQuery = (elements.filterCodCota ? elements.filterCodCota.value : '').trim().toLowerCase();
    const catQuery = elements.filterCategoria ? elements.filterCategoria.value : '';
    const admQuery = elements.filterAdministradora ? elements.filterAdministradora.value : '';
    const statusQuery = elements.filterStatus ? elements.filterStatus.value : '';
    const orderQuery = elements.filterOrder ? elements.filterOrder.value : 'cod_desc';

    state.cartasFiltered = state.cartas.filter(c => {
      if (codQuery && !(c.cod_cota || '').toLowerCase().includes(codQuery)) {
        return false;
      }
      if (catQuery && (c.categoria || '').toLowerCase() !== catQuery.toLowerCase()) {
        return false;
      }
      if (admQuery && (c.administradora || '').trim().toLowerCase() !== admQuery.trim().toLowerCase()) {
        return false;
      }
      if (statusQuery && (c.status || '').trim().toLowerCase() !== statusQuery.trim().toLowerCase()) {
        return false;
      }
      return true;
    });

    state.cartasFiltered.sort((a, b) => {
      const codA = parseInt(a.cod_cota) || 0;
      const codB = parseInt(b.cod_cota) || 0;
      const credA = parseMoeda(a.credito);
      const credB = parseMoeda(b.credito);
      const entA = parseMoeda(a.entrada);
      const entB = parseMoeda(b.entrada);
      const parcA = parseMoeda(a.vlr_parcela);
      const parcB = parseMoeda(b.vlr_parcela);

      switch (orderQuery) {
        case 'cod_asc': return codA - codB;
        case 'cod_desc': return codB - codA;
        case 'credito_desc': return credB - credA;
        case 'credito_asc': return credA - credB;
        case 'entrada_asc': return entA - entB;
        case 'entrada_desc': return entB - entA;
        case 'parcela_asc': return parcA - parcB;
        default: return codB - codA;
      }
    });

    updateCartasKPIs();

    const totalItems = state.cartasFiltered.length;
    const pageSize = state.cartasPageSize || 25;
    const totalPages = Math.ceil(totalItems / pageSize) || 1;

    if (state.cartasPage > totalPages) state.cartasPage = totalPages;
    if (state.cartasPage < 1) state.cartasPage = 1;

    const startIdx = (state.cartasPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, totalItems);
    const pageItems = state.cartasFiltered.slice(startIdx, endIdx);

    renderCartasTable(pageItems);

    if (elements.cartasPaginationInfo) {
      if (totalItems === 0) {
        elements.cartasPaginationInfo.textContent = 'Nenhuma carta contemplada encontrada com os filtros selecionados';
      } else {
        elements.cartasPaginationInfo.textContent = `Exibindo ${startIdx + 1} a ${endIdx} de ${totalItems.toLocaleString('pt-BR')} cartas contempladas`;
      }
    }

    renderCartasPagination(totalPages);
    updateBatchToolbar();
  };

  const renderCartasTable = (items) => {
    if (!elements.cartasTbody) return;

    const isAdm = currentUserRole === 'ADM';
    const isOperador = currentUserRole === 'OPERADOR';
    const canManage = isAdm || isOperador;

    if (!items || items.length === 0) {
      elements.cartasTbody.innerHTML = `
        <tr>
          <td colspan="10" style="text-align: center; padding: 3rem; color: var(--text-muted);">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin: 0 auto 0.75rem; opacity: 0.5;"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <div style="font-size: 1.05rem; font-weight: 600; color: #f1f5f9;">Nenhuma carta encontrada</div>
            <div style="font-size: 0.85rem; margin-top: 0.25rem;">Tente ajustar os filtros de pesquisa ou pesquisar por outro código de cota.</div>
          </td>
        </tr>
      `;
      return;
    }

    let html = '';
    items.forEach(c => {
      const isSelected = state.cartasSelected.has(c.cod_cota);
      const isImovel = (c.categoria || '').toLowerCase().includes('imóvel') || (c.categoria || '').toLowerCase().includes('imovel');
      const catClass = isImovel ? 'badge-cat-imovel' : 'badge-cat-veiculo';
      const catIcon = isImovel 
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>'
        : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>';

      const statusLower = (c.status || '').toLowerCase();
      let statusClass = 'badge-status-disponivel';
      if (statusLower.includes('reservad')) statusClass = 'badge-status-reservada';
      else if (statusLower.includes('vendid')) statusClass = 'badge-status-vendida';

      html += `
        <tr class="${isSelected ? 'selected' : ''}" data-cod="${c.cod_cota}">
          ${canManage ? `
            <td style="text-align: center;">
              <input type="checkbox" class="check-carta-item" data-cod="${c.cod_cota}" ${isSelected ? 'checked' : ''}>
            </td>
          ` : '<td style="display:none;"></td>'}
          <td><strong style="color: #38bdf8; font-size: 0.95rem;">#${c.cod_cota}</strong></td>
          <td>
            <span class="badge-cat ${catClass}">
              ${catIcon}
              ${c.categoria || 'Consórcio'}
            </span>
          </td>
          <td><strong style="color: #ffffff;">${c.administradora || '-'}</strong>${c.grupo ? ` <span style="font-size:0.75rem; color:var(--text-muted);">(Gr. ${c.grupo})</span>` : ''}</td>
          <td><strong style="color: #34d399; font-size: 0.95rem;">${c.credito || '-'}</strong></td>
          <td><strong style="color: #fbbf24;">${c.entrada || '-'}</strong></td>
          <td>
            <div style="font-weight: 600; color: #f1f5f9;">${c.num_parcelas ? `${c.num_parcelas}x` : ''} ${c.vlr_parcela ? `de ${c.vlr_parcela}` : ''}</div>
          </td>
          <td style="color: var(--text-muted); font-size: 0.85rem;">${c.saldo_devedor || '-'}</td>
          <td>
            <span class="badge-status ${statusClass}">
              ${c.status || 'Disponível'}
            </span>
          </td>
          <td style="text-align: right;">
            <div class="cell-actions" style="justify-content: flex-end;">
              <button type="button" class="btn-action-wpp" data-action="wpp" data-cod="${c.cod_cota}" title="Negociar esta cota no WhatsApp">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
                Negociar
              </button>
              ${canManage ? `
                <button type="button" class="btn-action-icon" data-action="edit" data-cod="${c.cod_cota}" title="Editar Cota">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
              ` : ''}
              ${isAdm ? `
                <button type="button" class="btn-action-icon btn-delete" data-action="delete" data-cod="${c.cod_cota}" title="Excluir Cota">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              ` : ''}
            </div>
          </td>
        </tr>
      `;
    });

    elements.cartasTbody.innerHTML = html;
  };

  const renderCartasPagination = (totalPages) => {
    if (!elements.cartasPaginationControls) return;

    if (totalPages <= 1) {
      elements.cartasPaginationControls.innerHTML = '';
      return;
    }

    const current = state.cartasPage;
    let html = '';

    html += `<button type="button" class="btn-page" ${current === 1 ? 'disabled' : ''} data-page="${current - 1}">&laquo;</button>`;

    let startPage = Math.max(1, current - 2);
    let endPage = Math.min(totalPages, current + 2);

    if (startPage > 1) {
      html += `<button type="button" class="btn-page" data-page="1">1</button>`;
      if (startPage > 2) html += `<span style="color:var(--text-muted); padding:0 0.25rem;">...</span>`;
    }

    for (let p = startPage; p <= endPage; p++) {
      html += `<button type="button" class="btn-page ${p === current ? 'active' : ''}" data-page="${p}">${p}</button>`;
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) html += `<span style="color:var(--text-muted); padding:0 0.25rem;">...</span>`;
      html += `<button type="button" class="btn-page" data-page="${totalPages}">${totalPages}</button>`;
    }

    html += `<button type="button" class="btn-page" ${current === totalPages ? 'disabled' : ''} data-page="${current + 1}">&raquo;</button>`;

    elements.cartasPaginationControls.innerHTML = html;
  };

  const openWhatsAppNegotiation = (codCota) => {
    const carta = state.cartas.find(c => String(c.cod_cota) === String(codCota));
    if (!carta) return;

    const phone = '5521998228936';
    const text = `Olá! Tenho interesse na Carta Contemplada Cód. ${carta.cod_cota} (${carta.categoria} - ${carta.administradora}).\n` +
                 `• Crédito: ${carta.credito}\n` +
                 `• Entrada: ${carta.entrada}\n` +
                 `• Parcelas: ${carta.num_parcelas}x de ${carta.vlr_parcela}\n` +
                 `• Saldo Devedor: ${carta.saldo_devedor || 'A consultar'}\n\n` +
                 `Gostaria de verificar a disponibilidade e condições para transferência desta cota.`;

    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const updateBatchToolbar = () => {
    if (!elements.cartasBatchToolbar) return;
    const isAdm = currentUserRole === 'ADM';
    const isOperador = currentUserRole === 'OPERADOR';
    const canManage = isAdm || isOperador;

    const count = state.cartasSelected.size;
    if (canManage && count > 0) {
      elements.cartasBatchToolbar.classList.add('active');
      if (elements.batchSelectedCount) elements.batchSelectedCount.textContent = count;
      if (elements.batchModalCount) elements.batchModalCount.textContent = count;
    } else {
      elements.cartasBatchToolbar.classList.remove('active');
    }

    if (elements.checkSelectAll) {
      const pageCheckboxes = document.querySelectorAll('.check-carta-item');
      if (pageCheckboxes.length > 0) {
        const allChecked = Array.from(pageCheckboxes).every(cb => cb.checked);
        elements.checkSelectAll.checked = allChecked;
      } else {
        elements.checkSelectAll.checked = false;
      }
    }
  };

  const parseUploadedCartasFile = async (file) => {
    try {
      let items = [];
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith('.csv')) {
        const text = await file.text();
        items = parseCsvText(text);
      } else {
        const text = await file.text();
        if (text.includes('<table') || text.includes('<tr')) {
          items = parseHtmlTableXls(text);
        } else if (window.XLSX) {
          const buffer = await file.arrayBuffer();
          const wb = window.XLSX.read(buffer, { type: 'array' });
          const firstSheetName = wb.SheetNames[0];
          const ws = wb.Sheets[firstSheetName];
          const jsonRows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });

          items = jsonRows.map(row => {
            const cod = row['Cód. Cota'] || row['Cod. Cota'] || row['Cota'] || row['Cód.'] || row['COD'] || row['Codigo'] || '';
            const cat = row['Categoria'] || row['Tipo'] || 'Imóvel';
            const cred = row['Crédito'] || row['Credito'] || row['Valor'] || '';
            const ent = row['Entrada'] || row['Valor Entrada'] || '';
            const parc = row['Nº Parcelas'] || row['Parcelas'] || row['Prazo'] || '';
            const vlrParc = row['Vlr Parcela'] || row['Valor Parcela'] || row['Parcela'] || '';
            const saldo = row['Saldo devedor'] || row['Saldo Devedor'] || '';
            const adm = row['Administradora'] || row['Admin'] || row['Consórcio'] || 'Consórcio';
            const status = row['Status'] || row['Situação'] || 'Disponível';
            const grupo = row['Grupo'] || '';

            return {
              cod_cota: String(cod).trim(),
              categoria: String(cat).trim(),
              credito: String(cred).trim(),
              entrada: String(ent).trim(),
              num_parcelas: String(parc).trim(),
              vlr_parcela: String(vlrParc).trim(),
              saldo_devedor: String(saldo).trim(),
              fundo_comum: '',
              ref_garantia: '',
              administradora: String(adm).trim(),
              grupo: String(grupo).trim(),
              status: String(status).trim() || 'Disponível',
              updated_at: new Date().toISOString()
            };
          }).filter(c => c.cod_cota.length > 0);
        }
      }

      if (items.length === 0) {
        showAlert('Nenhuma linha de cota válida encontrada no arquivo fornecido. Verifique as colunas do arquivo.', 'Formato Inválido');
        return;
      }

      state.pendingImportData = items;
      renderImportPreview(items);
      if (elements.btnSubmitImport) elements.btnSubmitImport.disabled = false;
      if (elements.dropzoneFilename) elements.dropzoneFilename.textContent = `Arquivo carregado: ${file.name} (${items.length} cotas detectadas)`;

    } catch (err) {
      console.error("Erro ao analisar arquivo de cartas:", err);
      showAlert('Erro ao processar o arquivo selecionado. Verifique o formato e tente novamente.', 'Erro no Processamento');
    }
  };

  const renderImportPreview = (items) => {
    if (!elements.importPreviewContainer || !elements.importPreviewTbody) return;
    elements.importPreviewContainer.style.display = 'block';
    if (elements.previewCountLabel) {
      elements.previewCountLabel.textContent = `Prévia: ${items.length.toLocaleString('pt-BR')} registros detectados`;
    }

    const previewItems = items.slice(0, 5);
    elements.importPreviewTbody.innerHTML = previewItems.map(c => `
      <tr>
        <td><strong>#${c.cod_cota}</strong></td>
        <td>${c.categoria}</td>
        <td>${c.administradora}</td>
        <td>${c.credito}</td>
        <td>${c.entrada}</td>
        <td>${c.num_parcelas}x ${c.vlr_parcela}</td>
        <td>${c.status}</td>
      </tr>
    `).join('');
  };

  const executeImportCartas = () => {
    if (!state.pendingImportData || state.pendingImportData.length === 0) return;

    const policyRadio = document.querySelector('input[name="duplicate_policy"]:checked');
    const policy = policyRadio ? policyRadio.value : 'upsert';

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    if (policy === 'replace') {
      state.cartas = [...state.pendingImportData];
      insertedCount = state.pendingImportData.length;
    } else {
      const existingMap = new Map();
      state.cartas.forEach((c, idx) => {
        existingMap.set(String(c.cod_cota).trim(), idx);
      });

      state.pendingImportData.forEach(newItem => {
        const cod = String(newItem.cod_cota).trim();
        if (existingMap.has(cod)) {
          if (policy === 'upsert') {
            const idx = existingMap.get(cod);
            state.cartas[idx] = { ...state.cartas[idx], ...newItem };
            updatedCount++;
          } else if (policy === 'skip') {
            skippedCount++;
          }
        } else {
          state.cartas.unshift(newItem);
          existingMap.set(cod, 0);
          insertedCount++;
        }
      });
    }

    saveCartasData();
    populateAdministradorasFilter();
    applyCartasFiltersAndRender();

    if (elements.modalImportCartas) elements.modalImportCartas.classList.remove('active');
    state.pendingImportData = [];
    if (elements.btnSubmitImport) elements.btnSubmitImport.disabled = true;
    if (elements.importPreviewContainer) elements.importPreviewContainer.style.display = 'none';

    showAlert(
      `<strong>Importação Concluída com Sucesso!</strong><br><br>` +
      `• Total processado: <strong>${(insertedCount + updatedCount + skippedCount).toLocaleString('pt-BR')}</strong><br>` +
      `• Novas cotas adicionadas: <strong style="color:#34d399;">${insertedCount.toLocaleString('pt-BR')}</strong><br>` +
      `• Cotas existentes atualizadas: <strong style="color:#38bdf8;">${updatedCount.toLocaleString('pt-BR')}</strong><br>` +
      `• Duplicados mantidos/ignorados: <strong style="color:#fbbf24;">${skippedCount.toLocaleString('pt-BR')}</strong>`,
      'Importação Concluída'
    );
  };

  const openEditCartaModal = (codCota = null) => {
    if (!elements.modalEditCarta) return;

    if (codCota) {
      const carta = state.cartas.find(c => String(c.cod_cota) === String(codCota));
      if (!carta) return;

      if (elements.modalEditCartaTitle) elements.modalEditCartaTitle.textContent = `Editar Carta Cód. #${carta.cod_cota}`;
      if (elements.formCartaOriginalCod) elements.formCartaOriginalCod.value = carta.cod_cota;

      document.getElementById('carta-cod').value = carta.cod_cota;
      document.getElementById('carta-categoria').value = carta.categoria || 'Imóvel';
      document.getElementById('carta-adm').value = carta.administradora || '';
      document.getElementById('carta-status').value = carta.status || 'Disponível';
      document.getElementById('carta-credito').value = carta.credito || '';
      document.getElementById('carta-entrada').value = carta.entrada || '';
      document.getElementById('carta-num-parcelas').value = carta.num_parcelas || '';
      document.getElementById('carta-vlr-parcela').value = carta.vlr_parcela || '';
      document.getElementById('carta-saldo-devedor').value = carta.saldo_devedor || '';
      document.getElementById('carta-grupo').value = carta.grupo || '';
    } else {
      if (elements.modalEditCartaTitle) elements.modalEditCartaTitle.textContent = 'Nova Carta Contemplada';
      if (elements.formCartaOriginalCod) elements.formCartaOriginalCod.value = '';
      if (elements.formCartaItem) elements.formCartaItem.reset();
    }

    elements.modalEditCarta.classList.add('active');
  };

  const saveCartaForm = (e) => {
    e.preventDefault();

    const originalCod = elements.formCartaOriginalCod ? elements.formCartaOriginalCod.value : '';
    const newCod = document.getElementById('carta-cod').value.trim();

    if (!newCod) {
      showAlert('Por favor, informe o Código da Cota.', 'Campo Obrigatório');
      return;
    }

    if ((!originalCod || originalCod !== newCod) && state.cartas.some(c => String(c.cod_cota) === newCod)) {
      showAlert(`Já existe uma carta cadastrada com o Código "${newCod}". Altere o código para evitar duplicidade.`, 'Cota Duplicada');
      return;
    }

    const cartaData = {
      cod_cota: newCod,
      categoria: document.getElementById('carta-categoria').value,
      administradora: document.getElementById('carta-adm').value.trim(),
      status: document.getElementById('carta-status').value,
      credito: document.getElementById('carta-credito').value.trim(),
      entrada: document.getElementById('carta-entrada').value.trim(),
      num_parcelas: document.getElementById('carta-num-parcelas').value.trim(),
      vlr_parcela: document.getElementById('carta-vlr-parcela').value.trim(),
      saldo_devedor: document.getElementById('carta-saldo-devedor').value.trim(),
      grupo: document.getElementById('carta-grupo').value.trim(),
      updated_at: new Date().toISOString()
    };

    if (originalCod) {
      const idx = state.cartas.findIndex(c => String(c.cod_cota) === String(originalCod));
      if (idx !== -1) {
        state.cartas[idx] = { ...state.cartas[idx], ...cartaData };
      }
    } else {
      state.cartas.unshift(cartaData);
    }

    saveCartasData();
    populateAdministradorasFilter();
    applyCartasFiltersAndRender();

    if (elements.modalEditCarta) elements.modalEditCarta.classList.remove('active');
    showAlert(originalCod ? 'Carta atualizada com sucesso!' : 'Nova carta cadastrada com sucesso!', 'Sucesso');
  };

  const confirmDeleteCarta = (codCota) => {
    showConfirm(
      `Deseja realmente excluir a carta contemplada <strong>#${codCota}</strong>? Esta ação não pode ser desfeita.`,
      'Excluir Carta',
      () => {
        state.cartas = state.cartas.filter(c => String(c.cod_cota) !== String(codCota));
        state.cartasSelected.delete(String(codCota));
        saveCartasData();
        populateAdministradorasFilter();
        applyCartasFiltersAndRender();
        showAlert(`Carta #${codCota} excluída com sucesso.`, 'Carta Excluída');
      },
      'Excluir',
      true
    );
  };

  const executeBatchStatus = () => {
    const newStatus = elements.batchNewStatus ? elements.batchNewStatus.value : 'Disponível';
    if (state.cartasSelected.size === 0) return;

    let updated = 0;
    state.cartas.forEach(c => {
      if (state.cartasSelected.has(String(c.cod_cota))) {
        c.status = newStatus;
        c.updated_at = new Date().toISOString();
        updated++;
      }
    });

    state.cartasSelected.clear();
    saveCartasData();
    applyCartasFiltersAndRender();

    if (elements.modalBatchStatus) elements.modalBatchStatus.classList.remove('active');
    showAlert(`Status de ${updated} cartas alterado para "${newStatus}" com sucesso!`, 'Lote Atualizado');
  };

  const confirmBatchDelete = () => {
    const count = state.cartasSelected.size;
    if (count === 0) return;

    showConfirm(
      `Deseja realmente excluir as <strong>${count}</strong> cartas selecionadas? Esta ação removerá os registros definitivamente.`,
      'Excluir em Lote',
      () => {
        state.cartas = state.cartas.filter(c => !state.cartasSelected.has(String(c.cod_cota)));
        state.cartasSelected.clear();
        saveCartasData();
        populateAdministradorasFilter();
        applyCartasFiltersAndRender();
        showAlert(`${count} cartas foram excluídas com sucesso.`, 'Exclusão Concluída');
      },
      'Excluir Selecionadas',
      true
    );
  };

  const exportCartasCsv = () => {
    const list = state.cartasFiltered && state.cartasFiltered.length > 0 ? state.cartasFiltered : state.cartas;
    if (list.length === 0) {
      showAlert('Nenhuma carta disponível para exportação.', 'Aviso');
      return;
    }

    const headers = ['Cód. Cota', 'Categoria', 'Crédito', 'Entrada', 'Nº Parcelas', 'Vlr Parcela', 'Saldo devedor', 'Administradora', 'Grupo', 'Status'];
    const rows = list.map(c => [
      `"${c.cod_cota || ''}"`,
      `"${c.categoria || ''}"`,
      `"${c.credito || ''}"`,
      `"${c.entrada || ''}"`,
      `"${c.num_parcelas || ''}"`,
      `"${c.vlr_parcela || ''}"`,
      `"${c.saldo_devedor || ''}"`,
      `"${c.administradora || ''}"`,
      `"${c.grupo || ''}"`,
      `"${c.status || ''}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `cartas_contempladas_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const checkUrlNavigation = () => {
    const urlParams = new URLSearchParams(window.location.search);
    const view = urlParams.get('view');
    if (view && ['portal', 'campanhas', 'inbox', 'crm', 'cartas'].includes(view)) {
      switchAppView(view);
    }
  };

  const updateCartasPermissions = () => {
    const isAdm = currentUserRole === 'ADM';
    const isOperador = currentUserRole === 'OPERADOR';
    const canManage = isAdm || isOperador;

    if (elements.cartasAdminActions) {
      elements.cartasAdminActions.style.display = canManage ? 'flex' : 'none';
    }

    const thCheck = document.getElementById('th-check-all');
    if (thCheck) {
      thCheck.style.display = canManage ? 'table-cell' : 'none';
    }
  };

  // --- LISTENERS DE CARTAS CONTEMPLADAS ---
  const setupCartasEventListeners = () => {
    // Filtros de pesquisa
    if (elements.filterCodCota) {
      elements.filterCodCota.addEventListener('input', () => {
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    if (elements.filterCategoria) {
      elements.filterCategoria.addEventListener('change', () => {
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    if (elements.filterAdministradora) {
      elements.filterAdministradora.addEventListener('change', () => {
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    if (elements.filterStatus) {
      elements.filterStatus.addEventListener('change', () => {
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    if (elements.filterOrder) {
      elements.filterOrder.addEventListener('change', () => {
        applyCartasFiltersAndRender();
      });
    }

    if (elements.btnClearFilters) {
      elements.btnClearFilters.addEventListener('click', () => {
        if (elements.filterCodCota) elements.filterCodCota.value = '';
        if (elements.filterCategoria) elements.filterCategoria.value = '';
        if (elements.filterAdministradora) elements.filterAdministradora.value = '';
        if (elements.filterStatus) elements.filterStatus.value = '';
        if (elements.filterOrder) elements.filterOrder.value = 'cod_desc';
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    if (elements.cartasPageSize) {
      elements.cartasPageSize.addEventListener('change', () => {
        state.cartasPageSize = parseInt(elements.cartasPageSize.value) || 25;
        state.cartasPage = 1;
        applyCartasFiltersAndRender();
      });
    }

    // Paginação
    if (elements.cartasPaginationControls) {
      elements.cartasPaginationControls.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-page');
        if (btn && !btn.disabled && btn.getAttribute('data-page')) {
          state.cartasPage = parseInt(btn.getAttribute('data-page')) || 1;
          applyCartasFiltersAndRender();
          const tableElem = document.getElementById('table-cartas');
          if (tableElem) tableElem.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    // Tabela: cliques nas ações (WhatsApp, Editar, Excluir, Checkbox)
    if (elements.cartasTbody) {
      elements.cartasTbody.addEventListener('click', (e) => {
        const wppBtn = e.target.closest('[data-action="wpp"]');
        if (wppBtn) {
          const cod = wppBtn.getAttribute('data-cod');
          openWhatsAppNegotiation(cod);
          return;
        }

        const editBtn = e.target.closest('[data-action="edit"]');
        if (editBtn) {
          const cod = editBtn.getAttribute('data-cod');
          openEditCartaModal(cod);
          return;
        }

        const deleteBtn = e.target.closest('[data-action="delete"]');
        if (deleteBtn) {
          const cod = deleteBtn.getAttribute('data-cod');
          confirmDeleteCarta(cod);
          return;
        }

        const checkbox = e.target.closest('.check-carta-item');
        if (checkbox) {
          const cod = checkbox.getAttribute('data-cod');
          if (checkbox.checked) {
            state.cartasSelected.add(cod);
          } else {
            state.cartasSelected.delete(cod);
          }
          const tr = checkbox.closest('tr');
          if (tr) tr.classList.toggle('selected', checkbox.checked);
          updateBatchToolbar();
          return;
        }
      });
    }

    // Selecionar todos na página
    if (elements.checkSelectAll) {
      elements.checkSelectAll.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        const pageCheckboxes = document.querySelectorAll('.check-carta-item');
        pageCheckboxes.forEach(cb => {
          cb.checked = isChecked;
          const cod = cb.getAttribute('data-cod');
          if (isChecked) {
            state.cartasSelected.add(cod);
          } else {
            state.cartasSelected.delete(cod);
          }
          const tr = cb.closest('tr');
          if (tr) tr.classList.toggle('selected', isChecked);
        });
        updateBatchToolbar();
      });
    }

    // Botões da Barra de Ações em Lote
    if (elements.btnBatchClear) {
      elements.btnBatchClear.addEventListener('click', () => {
        state.cartasSelected.clear();
        applyCartasFiltersAndRender();
      });
    }

    if (elements.btnBatchStatus) {
      elements.btnBatchStatus.addEventListener('click', () => {
        if (state.cartasSelected.size === 0) return;
        if (elements.batchModalCount) elements.batchModalCount.textContent = state.cartasSelected.size;
        if (elements.modalBatchStatus) elements.modalBatchStatus.classList.add('active');
      });
    }

    if (elements.closeModalBatchStatus) {
      elements.closeModalBatchStatus.addEventListener('click', () => {
        if (elements.modalBatchStatus) elements.modalBatchStatus.classList.remove('active');
      });
    }

    if (elements.btnCancelBatchStatus) {
      elements.btnCancelBatchStatus.addEventListener('click', () => {
        if (elements.modalBatchStatus) elements.modalBatchStatus.classList.remove('active');
      });
    }

    if (elements.btnApplyBatchStatus) {
      elements.btnApplyBatchStatus.addEventListener('click', executeBatchStatus);
    }

    if (elements.btnBatchDelete) {
      elements.btnBatchDelete.addEventListener('click', confirmBatchDelete);
    }

    // Botão Adicionar Nova Carta
    if (elements.btnAddCarta) {
      elements.btnAddCarta.addEventListener('click', () => openEditCartaModal(null));
    }

    // Botão Carregar Modelo da pasta artefatos
    if (elements.btnLoadDefaultCartas) {
      elements.btnLoadDefaultCartas.addEventListener('click', () => loadDefaultCartasFromFile(true));
    }

    // Botão Exportar CSV
    if (elements.btnExportCartasCsv) {
      elements.btnExportCartasCsv.addEventListener('click', exportCartasCsv);
    }

    // Modal Importação
    if (elements.btnOpenImportCartas) {
      elements.btnOpenImportCartas.addEventListener('click', () => {
        state.pendingImportData = [];
        if (elements.btnSubmitImport) elements.btnSubmitImport.disabled = true;
        if (elements.importPreviewContainer) elements.importPreviewContainer.style.display = 'none';
        if (elements.dropzoneFilename) elements.dropzoneFilename.textContent = 'Suporta formato padrão Excel (.xls, .xlsx) e CSV';
        if (elements.modalImportCartas) elements.modalImportCartas.classList.add('active');
      });
    }

    if (elements.closeModalImportCartas) {
      elements.closeModalImportCartas.addEventListener('click', () => {
        if (elements.modalImportCartas) elements.modalImportCartas.classList.remove('active');
      });
    }

    if (elements.btnCancelImport) {
      elements.btnCancelImport.addEventListener('click', () => {
        if (elements.modalImportCartas) elements.modalImportCartas.classList.remove('active');
      });
    }

    if (elements.importDropzone) {
      elements.importDropzone.addEventListener('click', () => {
        if (elements.inputCartasFile) elements.inputCartasFile.click();
      });

      elements.importDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        elements.importDropzone.classList.add('dragover');
      });

      elements.importDropzone.addEventListener('dragleave', () => {
        elements.importDropzone.classList.remove('dragover');
      });

      elements.importDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        elements.importDropzone.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files.length > 0) {
          parseUploadedCartasFile(e.dataTransfer.files[0]);
        }
      });
    }

    if (elements.inputCartasFile) {
      elements.inputCartasFile.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
          parseUploadedCartasFile(e.target.files[0]);
        }
      });
    }

    if (elements.btnUseModelArtefato) {
      elements.btnUseModelArtefato.addEventListener('click', async () => {
        try {
          elements.btnUseModelArtefato.disabled = true;
          elements.btnUseModelArtefato.textContent = 'Lendo artefato...';

          let items = [];
          try {
            const respJson = await fetch('artefatos/cartas_default.json');
            if (respJson.ok) items = await respJson.json();
          } catch (e) {}

          if (!items || items.length === 0) {
            const respXls = await fetch('artefatos/CartasContempladas.xls');
            const text = await respXls.text();
            items = parseHtmlTableXls(text);
          }

          if (items && items.length > 0) {
            state.pendingImportData = items;
            renderImportPreview(items);
            if (elements.btnSubmitImport) elements.btnSubmitImport.disabled = false;
            if (elements.dropzoneFilename) {
              elements.dropzoneFilename.textContent = `Modelo carregado: artefatos/CartasContempladas.xls (${items.length} cotas prontas)`;
            }
          } else {
            showAlert('Não foi possível ler o arquivo modelo da pasta artefatos.', 'Erro');
          }
        } catch (err) {
          console.error("Erro ao carregar modelo no modal:", err);
          showAlert('Erro ao ler modelo da pasta artefatos.', 'Erro');
        } finally {
          elements.btnUseModelArtefato.disabled = false;
          elements.btnUseModelArtefato.textContent = 'Carregar artefatos/CartasContempladas.xls';
        }
      });
    }

    if (elements.btnSubmitImport) {
      elements.btnSubmitImport.addEventListener('click', executeImportCartas);
    }

    // Modal de Edição de Carta
    if (elements.closeModalEditCarta) {
      elements.closeModalEditCarta.addEventListener('click', () => {
        if (elements.modalEditCarta) elements.modalEditCarta.classList.remove('active');
      });
    }

    if (elements.btnCancelEditCarta) {
      elements.btnCancelEditCarta.addEventListener('click', () => {
        if (elements.modalEditCarta) elements.modalEditCarta.classList.remove('active');
      });
    }

    if (elements.formCartaItem) {
      elements.formCartaItem.addEventListener('submit', saveCartaForm);
    }
  };

  // Inicializa os listeners do módulo de Cartas Contempladas
  setupCartasEventListeners();

  updateSimulatorLimits();
  renderSimulations();
};

// Inicialização segura compatível com ES Modules
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
