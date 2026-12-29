(function () {
  function downloadButton(attrs) {
    return '<button type="button" class="file-icon file-cite-dl" ' + attrs + ' aria-label="Download"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-download"></use></svg></button>';
  }

  function fileKindOf(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (/^(png|jpe?g|gif|webp|svg)$/.test(ext)) return 'image';
    if (ext === 'md') return 'markdown';
    if (ext === 'csv') return 'csv';
    if (/^(db|sqlite|sqlite3)$/.test(ext)) return 'sqlite';
    if (ext === 'docx') return 'docx';
    if (ext === 'html' || ext === 'htm') return 'html';
    if (ext === 'js' || ext === 'mjs') return 'js';
    if (ext === 'php') return 'php';
    return 'text';
  }

  function citedPath(line) {
    const text = String(line || '').trim().replace(/^`([^`]+)`$/, '$1');
    if (!/^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.(?:md|pdf|txt|csv|json|svg|html|png|jpe?g|gif|webp|py|php|js|css)$/.test(text)) {
      return '';
    }
    if (text.indexOf('..') !== -1) return '';
    return text;
  }

  function stripChatTags(src) {
    return String(src || '').replace(/<\/?chat\b[^>]*>/gi, '');
  }

  function stripToolResultLeak(src) {
    const text = String(src || '');
    const lines = text.split('\n');
    const out = [];
    let dropping = false;
    const partial = text.length > 0 && !text.endsWith('\n');
    const last = partial ? lines.length - 1 : lines.length;
    for (let i = 0; i < last; i++) {
      const line = lines[i];
      const trim = line.replace(/^[ \t]+/, '');
      if (dropping) {
        if (trim === '') dropping = false;
        continue;
      }
      if (/^TOOL RESULT \S+:/i.test(trim)) {
        dropping = true;
        continue;
      }
      out.push(line);
    }
    if (partial) {
      const line = lines[lines.length - 1];
      const trim = line.replace(/^[ \t]+/, '');
      const header = 'TOOL RESULT ';
      const prefix = trim === '' || /^TOOL RESULT(?:\s+\S*)?$/i.test(trim) || (trim.length < header.length && header.slice(0, trim.length).toUpperCase() === trim.toUpperCase());
      if (!dropping && !prefix && !/^TOOL RESULT \S+:/i.test(trim)) out.push(line);
    }
    return out.join('\n');
  }

  function stripLeakedThink(src) {
    let text = String(src || '');
    text = text.replace(/<(?:think|thinking|reasoning|thought)\b[^>]*>[\s\S]*?<\/(?:think|thinking|reasoning|thought)>/gi, '');
    const closer = /<\/(?:think|thinking|reasoning|thought)>/gi;
    let last = null;
    let match;
    while ((match = closer.exec(text)) !== null) last = match;
    if (last) {
      const after = text.slice(last.index + last[0].length);
      const before = text.slice(0, last.index);
      text = after.trim() ? after : before;
    }
    text = text.replace(/<(?:think|thinking|reasoning|thought)\b[^>]*>[\s\S]*$/i, '');
    return text;
  }

  function citeHref(path, folder) {
    const kind = fileKindOf(path);
    if (!['pdf', 'image', 'markdown', 'html', 'text'].includes(kind)) return '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(String(folder || ''))) return '';
    const rel = String(path || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
    if (!rel || rel.indexOf('..') !== -1) return '';
    return '/preview/project/' + encodeURIComponent(folder) + '/' + rel;
  }

  function citeHtml(path, folder) {
    const button = downloadButton('data-download="' + path + '"');
    const href = citeHref(path, folder);
    const name = href
      ? '<a class="file-cite-name" href="' + href + '" target="_blank" rel="noopener">' + path + '</a>'
      : '<span class="file-cite-name">' + path + '</span>';
    if (fileKindOf(path) === 'image' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(folder || ''))) {
      const src = '/api/workspace/raw?scope=project&amp;folder=' + encodeURIComponent(folder) + '&amp;path=' + encodeURIComponent(path);
      return '<div class="file-cite file-cite-image">' + button + '<img class="file-cite-shot" alt="" src="' + src + '">' + name + '</div>';
    }
    return '<div class="file-cite">' + button + name + '</div>';
  }

  function renderMarkdown(src, folder) {
    const fences = [];
    const cites = [];
    let text = stripLeakedThink(src)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    text = text.replace(/```([^\n]*)\n([\s\S]*?)```/g, function (_, info, code) {
      if (!String(code || '').trim()) return '\n';
      const label = String(info || '').trim();
      let button = '';
      const named = label.match(/^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.(?:md|txt|csv|json|svg|html|py|php|js|css)$/);
      if (named && named[0].indexOf('..') === -1) {
        button = downloadButton('data-name="' + named[0].split('/').pop() + '"');
      } else if (/^(md|markdown)$/i.test(label)) {
        button = downloadButton('data-name="note.md"');
      }
      const body = '<pre class="md-pre"><code>' + code + '</code></pre>';
      fences.push(button ? '<div class="md-file">' + button + body + '</div>' : body);
      return '\n@@FENCE' + (fences.length - 1) + '@@\n';
    });
    text = text.split('\n').map(function (line) {
      const path = citedPath(line);
      if (!path) return line;
      cites.push(citeHtml(path, folder));
      return '@@CITE' + (cites.length - 1) + '@@';
    }).join('\n');
    text = text.replace(/`([^`]+)`/g, '<code class="md-code">$1</code>');
    text = text.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    text = text.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    text = text.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/^[-*] (.+)$/gm, '<li>$1</li>');
    text = text.replace(/(?:<li>.*<\/li>\n?)+/g, function (block) {
      return '<ul>' + block + '</ul>';
    });
    text = text.split(/\n{2,}/).map(function (block) {
      if (/^\s*<(h\d|ul|pre|div)/.test(block) || block.indexOf('@@FENCE') !== -1) {
        return block;
      }
      if (block.indexOf('@@CITE') === -1) {
        return '<p>' + block.replace(/\n/g, '<br>') + '</p>';
      }
      return block.split('\n').map(function (line) {
        if (line.indexOf('@@CITE') !== -1) return line;
        if (line.trim() === '') return '';
        return '<p>' + line + '</p>';
      }).join('');
    }).join('');
    return text.replace(/@@FENCE(\d+)@@/g, function (_, index) {
      return fences[Number(index)] || '';
    }).replace(/@@CITE(\d+)@@/g, function (_, index) {
      return cites[Number(index)] || '';
    });
  }

  function start() {
    let treeDrag = null;
    let scrollGeneration = 0;
    const app = Vue.createApp({
      data() {
        const savedCollapse = localStorage.getItem('sidebarCollapsed');
        return {
          booting: true,
          authed: false,
          passwordSet: true,
          loginEmail: '',
          password: '',
          loginError: '',
          currentUser: null,
          users: [],
          userEdit: { id: 0, name: '', email: '', password: '', admin: false, builtin: false, privileges: {} },
          userError: '',
          tab: 'chat',
          mobileNav: false,
          sidebarCollapsed: savedCollapse === null ? window.innerWidth < 1024 : savedCollapse === '1',
          nav: [
            { id: 'chat', label: 'Chat', icon: 'i-chat' },
            { id: 'tasks', label: 'Tasks', icon: 'i-tasks' },
            { id: 'research', label: 'Research', icon: 'i-research' },
            { id: 'workflows', label: 'Workflows', icon: 'i-workflow' },
            { id: 'workspace', label: 'Files', icon: 'i-workspace' },
            { id: 'agents', label: 'Activity', icon: 'i-agents' },
            { id: 'skills', label: 'Skills', icon: 'i-skills' },
            { id: 'setup', label: 'Setup', icon: 'i-setup' }
          ],
          projects: [],
          projectId: Number(localStorage.getItem('projectId') || 0),
          researchMissions: [],
          researchSlug: '',
          researchBoard: null,
          researchError: '',
          researchBusy: false,
          researchFormOpen: false,
          researchTreeOpen: false,
          researchDash: 'ideas',
          researchForm: { title: '', question: '', limits: '' },
          researchBriefOpen: false,
          researchBriefQuestion: '',
          researchBriefScope: '',
          researchSendNote: '',
          researchSelected: 0,
          researchDirection: '',
          researchDirectionFocused: false,
          researchStatement: '',
          researchEditId: 0,
          researchEditText: '',
          researchIdeaOpen: false,
          researchIdeaParent: 0,
          researchIdeaText: '',
          researchZoom: 1,
          researchOpenHeight: 0,
          researchAsk: null,
          researchAskLog: [],
          researchAskText: '',
          researchAskBusy: false,
          researchAskError: '',
          researchPanning: null,
          researchPoll: 0,
          workflows: [],
          workflow: null,
          workflowError: '',
          workflowBusy: false,
          workflowSelected: '',
          workflowHistoryOpen: false,
          wfNodeTypes: ['agent', 'skill', 'mcp', 'condition', 'merge', 'human', 'end'],
          wfAddFrom: '',
          wfAddCond: '',
          wfDrag: null,
          wfConnect: null,
          wfPointer: { x: 0, y: 0 },
          messages: [],
          context: { used: 0, total: 0 },
          compressing: false,
          compressArmed: false,
          compressError: '',
          compressNote: '',
          clearingContext: false,
          draft: '',
          attachments: [],
          sending: false,
          stickToBottom: true,
          chatAutoScrolling: false,
          chatAbort: null,
          chatGeneration: '',
          chatStreamProject: 0,
          userStop: false,
          stopBusy: false,
          stopError: '',
          runStopping: false,
          parallelWork: false,
          heartbeatPaused: false,
          startBusy: false,
          toolPending: false,
          streamEnded: false,
          unsavedReply: '',
          unsavedDetail: null,
          steerText: '',
          slowTimer: null,
          slowReply: false,
          waitPhase: '',
          answerStarted: false,
          live: '',
          liveAgent: 'orchestrator',
          liveDetail: { thinking: [], tools: [] },
          replyId: null,
          traceOpen: {},
          delegation: null,
          actionPrompt: null,
          pendingActions: [],
          termsNeeded: false,
          termsVersion: '1',
          complianceIntendedPurpose: '',
          complianceDisclosure: '',
          complianceEvents: [],
          complianceForm: {
            ai_act_applies: '',
            responsible_person: '',
            intended_use: '',
            compliance_logging: false,
            hitl_external_actions: false,
            retention_days: 90
          },
          complianceMessage: '',
          complianceError: false,
          disclosureCopied: false,
          streamError: '',
          chatQuery: '',
          chatHits: 0,
          chatHitIndex: 0,
          tasks: [],
          taskDraft: '',
          addingTask: false,
          newSteps: [],
          newStepTitle: '',
          newStepDetail: '',
          newStepAgent: 'orchestrator',
          openTask: null,
          openSubtask: null,
          expandedTasks: {},
          hiddenStepResults: {},
          openArchive: null,
          dragTaskId: null,
          dragTaskOrder: '',
          dragCard: null,
          dragStepKey: '',
          dragStepList: '',
          dragStepOrder: '',
          dragStepCard: null,
          taskEdit: {},
          subtaskEdit: { title: '', description: '', assigned_agent: 'orchestrator' },
          subtaskDrafts: {},
          subtaskDetails: {},
          subtaskAgents: {},
          humanNotes: {},
          humanStepError: '',
          humanStepErrorId: 0,
          finishedOpen: false,
          archiveOpen: false,
          taskError: '',
          subtaskError: '',
          taskFilter: { state: 'todo' },
          taskLoading: false,
          agentNames: ['human', 'orchestrator', 'researcher', 'writer', 'coder', 'analyst', 'marketer'],
          tree: [],
          filePath: '',
          fileName: '',
          fileScope: '',
          fileFolder: '',
          fileRel: '',
          fileIsDir: false,
          fileContent: '',
          fileDraft: '',
          fileEditing: false,
          fileError: '',
          showingSearch: false,
          vaultOpen: false,
          restoredVault: {},
          backups: [],
          trash: [],
          wikiWhich: 'central',
          wikiFiles: [],
          wikiName: 'projects_index.md',
          wikiContent: '',
          wikiQuery: '',
          wikiResult: '',
          searchHits: [],
          fileMarkdown: false,
          filePreviewUrl: '',
          fileLoad: 0,
          fileKey: '',
          treeMenu: null,
          treeError: '',
          treeOverKey: '',
          structuredData: null,
          structuredLoading: false,
          structuredTableName: '',
          agents: [],
          logs: [],
          loopLogs: [],
          logAgent: '',
          logLatest: {},
          logLatestProject: -1,
          openLogs: {},
          skills: [],
          selectedSkillId: 0,
          skillCreating: false,
          skillEditing: false,
          skillForm: {},
          skillError: '',
          settings: {},
          hardware: null,
          setupMessage: '',
          restarting: false,
          restartError: '',
          providerTestBusy: false,
          providerTestMessage: '',
          providerTestError: false,
          backupFolders: [],
          backupBusy: false,
          backupError: '',
          restoreBusy: false,
          restoreMessage: '',
          restoreError: '',
          restoreToken: '',
          restoreCount: 0,
          restoreConflicts: [],
          restoreChoices: {},
          updateInfo: null,
          updateBusy: false,
          updateMessage: '',
          ollamaModels: [],
          ollamaError: '',
          ollamaInstallError: '',
          ollamaProgress: '',
          ollamaPullName: '',
          ollamaBusy: false,
          emailAccounts: [],
          emailMessage: '',
          emailError: false,
          emailForm: { project_id: 0, from_name: '', from_email: '', smtp_host: '', smtp_port: 587, smtp_security: 'tls', username: '', password: '' },
          ftpAccounts: [],
          ftpMessage: '',
          ftpError: false,
          ftpForm: { project_id: 0, label: '', host: '', port: 21, security: 'ftp', username: '', password: '' },
          mcpServers: [],
          mcpMessage: '',
          mcpError: false,
          mcpBusyId: 0,
          mcpForm: { label: '', target: '', env: '' },
          mcpPicks: [
            { label: 'GitHub', target: 'https://api.githubcopilot.com/mcp/', env: 'AUTHORIZATION=Bearer ' },
            { label: 'Google Drive', target: 'https://drivemcp.googleapis.com/mcp/v1', env: '' },
            { label: 'Google Calendar', target: 'https://calendarmcp.googleapis.com/mcp/v1', env: '' },
            { label: 'Slack', target: 'https://mcp.slack.com/mcp', env: '' },
            { label: 'Postgres / Database Toolbox', target: 'npx -y @toolbox-sdk/server --prebuilt=postgres', env: 'POSTGRES_HOST=127.0.0.1\nPOSTGRES_PORT=5432\nPOSTGRES_DATABASE=\nPOSTGRES_USER=\nPOSTGRES_PASSWORD=' },
            { label: 'Todoist', target: 'https://ai.todoist.net/mcp', env: '' },
            { label: 'PayPal', target: 'npx -y @paypal/mcp --tools=all', env: 'PAYPAL_ACCESS_TOKEN=\nPAYPAL_ENVIRONMENT=SANDBOX' }
          ],
          cloudKeyDraft: '',
          modelLoad: null,
          awaitingModel: false,
          passwordForm: { current: '', next: '', confirm: '' },
          passwordMessage: '',
          systemControlPassword: '',
          systemControlMessage: '',
          systemControlError: false,
          projectModal: false,
          projectError: '',
          projectForm: { name: '', description: '', goals: '', limitations: '', role: '' },
          projectEdit: null,
          projectEditName: '',
          projectEditError: '',
          projectFolderChoice: false,
          projectOpener: null,
          pollTimer: null,
          healthTick: 0,
          scheduledPoll: 0,
          selectHold: false
        };
      },
      computed: {
        currentLabel() {
          if (this.tab === 'compliance') return 'Compliance';
          const item = this.nav.find((entry) => entry.id === this.tab);
          return item ? item.label : 'Agent';
        },
        currentProject() {
          return this.projects.find((project) => project.id === this.projectId) || null;
        },
        showModelLoader() {
          const load = this.modelLoad;
          if (!load || load.ready !== false) return false;
          if (load.error) return true;
          if (this.sending || this.awaitingModel || load.scratch === false) return false;
          return true;
        },
        chatLocked() {
          if (this.awaitingModel) return true;
          return this.showModelLoader;
        },
        healthBars() {
          const usage = (this.hardware && this.hardware.usage) || {};
          const details = usage.details || {};
          const number = function (value) {
            return String(Math.round(value / 1024));
          };
          const bar = function (label, raw, detail) {
            const used = detail ? Number(detail.used_mb) : NaN;
            const total = detail ? Number(detail.total_mb) : NaN;
            const fromAmounts = Number.isFinite(used) && total > 0;
            const n = fromAmounts ? (used / total) * 100 : Number(raw);
            const ok = Number.isFinite(n);
            const value = ok ? Math.max(0, Math.min(100, n)) : 0;
            const text = ok ? Math.round(value) + '%' : '—';
            return {
              label: label,
              value: value,
              text: fromAmounts
                ? number(used) + '/' + number(total) + 'GB (' + text + ')'
                : text
            };
          };
          const rows = [
            bar('CPU', usage.cpu, null),
            bar('RAM', usage.ram, details.ram),
            bar('VRAM', usage.vram, details.vram)
          ];
          const disks = Array.isArray(details.disks) ? details.disks.filter(function (disk) {
            return disk && Number(disk.total_mb) > 0;
          }).slice(0, 3) : [];
          if (disks.length > 1) {
            disks.forEach(function (disk, index) {
              rows.push(bar('HDD' + (index + 1), (Number(disk.used_mb) / Number(disk.total_mb)) * 100, disk));
            });
          } else {
            rows.push(bar('HDD', usage.disk, disks[0] || details.disk));
          }
          return rows;
        },
        sortedSkills() {
          const byName = function (a, b) {
            return String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' });
          };
          const own = this.skills.filter(function (skill) { return skill.created_by !== 'system'; }).sort(byName);
          const shipped = this.skills.filter(function (skill) { return skill.created_by === 'system'; }).sort(byName);
          return own.concat(shipped);
        },
        selectedSkill() {
          return this.skills.find((skill) => skill.id === this.selectedSkillId) || null;
        },
        chatFontPx() {
          const n = Number(this.settings.chat_font_size);
          if (!Number.isFinite(n)) return 16;
          return Math.max(13, Math.min(22, Math.round(n)));
        },
        mainAgent() {
          return this.agents.find((agent) => agent.name === 'orchestrator') || null;
        },
        taskAgent() {
          return this.agents.find((agent) => agent.name === 'scheduler') || null;
        },
        consultant() {
          return this.agents.find((agent) => agent.name === 'consultant') || null;
        },
        subAgents() {
          return this.agents.filter((agent) => agent.name !== 'orchestrator' && agent.name !== 'consultant' && agent.name !== 'scheduler');
        },
        flowInset() {
          const count = Math.max(this.subAgents.length, 1);
          const gaps = Math.max(count - 1, 0) * 10;
          return 'calc((100% - ' + gaps + 'px) / ' + (count * 2) + ' - 1px)';
        },
        flowLive() {
          return this.subAgents.some((agent) => agent.status === 'thinking' || agent.status === 'executing_tool')
            || !!(this.mainAgent && (this.mainAgent.status === 'thinking' || this.mainAgent.status === 'executing_tool'));
        },
        agentsBusy() {
          const projectId = this.projectId || 0;
          return this.agents.some((agent) => this.agentBusy(agent) && (agent.project_id || 0) === projectId);
        },
        mainWorking() {
          const main = this.mainAgent;
          if (!main || !this.agentBusy(main)) return false;
          return (main.project_id || 0) === (this.projectId || 0);
        },
        detachedWorking() {
          return this.mainWorking && !this.sending && !this.awaitingModel;
        },
        workingSubagents() {
          const rows = [];
          const seen = {};
          this.agents.forEach((agent) => {
            if (!agent || agent.name === 'orchestrator' || agent.name === 'scheduler' || !this.agentBusy(agent)) return;
            seen[agent.name] = true;
            rows.push(agent);
          });
          const hint = this.delegation;
          if (hint && hint.agent && hint.agent !== 'orchestrator' && hint.agent !== 'scheduler' && !seen[hint.agent]) {
            rows.push({
              name: hint.agent,
              status: 'thinking',
              project_id: null,
              project_label: hint.project || ''
            });
          }
          return rows;
        },
        stopReady() {
          return (this.agentsBusy || this.sending) && !this.stopBusy;
        },
        thinkingSpinner() {
          return (this.sending || this.awaitingModel) && !this.answerStarted && !this.streamError;
        },
        replyPinned() {
          return !!(this.replyId && this.messages.some((msg) => msg.id === this.replyId));
        },
        showLiveBubble() {
          if (this.replyPinned || (this.streamEnded && !this.streamError)) return false;
          const detail = this.liveDetail || {};
          return !!(this.sending || this.awaitingModel || this.live || (detail.thinking && detail.thinking.length) || (detail.tools && detail.tools.length));
        },
        thinkingLabel() {
          if (this.waitPhase === 'compressing' || this.compressing || this.compressArmed) return 'Compressing context';
          if (this.toolPending) return 'Calling a tool';
          if (!this.thinkingSpinner) {
            if (this.detachedWorking) return this.mainAgent.status === 'executing_tool' ? 'Calling a tool' : 'Thinking';
            return 'Working';
          }
          if (this.waitPhase === 'scheduled') return 'Waiting (agent busy with scheduled task)';
          if (!this.slowReply) return 'Thinking';
          const waiting = this.awaitingModel || (this.modelLoad && this.modelLoad.ready === false && !this.modelLoad.error);
          return waiting ? 'Taking longer than expected (loading model)' : 'Taking longer than expected';
        },
        compressSpinner() {
          if (!(this.compressing || this.compressArmed || this.waitPhase === 'compressing')) return false;
          const detail = this.liveDetail || {};
          const bubble = this.sending || this.awaitingModel || !!this.live || (detail.thinking && detail.thinking.length) || (detail.tools && detail.tools.length);
          return !bubble;
        },
        showCpu() {
          const settings = this.settings || {};
          if (settings.model_mode === 'cpu_failsafe') return true;
          return settings.cpu_fallback === '1';
        },
        fileKind() {
          if (this.fileIsDir) return 'dir';
          return fileKindOf(this.fileName || this.fileRel);
        },
        filePreview() {
          return this.fileKind === 'pdf' || this.fileKind === 'image';
        },
        structuredKind() {
          return ['csv', 'sqlite', 'docx'].includes(this.fileKind) ? this.fileKind : '';
        },
        canTrashWorkspace() {
          return !!(this.fileName && this.fileRel);
        },
        selectedStructuredTable() {
          if (!this.structuredData || this.structuredKind !== 'sqlite') return null;
          return this.structuredData.tables.find((table) => table.name === this.structuredTableName) || this.structuredData.tables[0] || null;
        },
        researchOptionCards() {
          const board = this.researchBoard;
          if (!board) return [];
          if (board.options_state === 'proposed' || board.options_state === 'accepted') {
            return Array.isArray(board.options) ? board.options : [];
          }
          return Array.isArray(board.options_snapshot) ? board.options_snapshot : [];
        },
        researchMap() {
          const board = this.researchBoard;
          const tree = (board && board.tree) || [];
          const mission = {
            id: 'mission',
            parent_id: 0,
            goal: true,
            statement: (board && (board.title || board.name)) || '',
            question: (board && board.question) || '',
            scope: (board && board.scope) || '',
            status: 'goal',
            confidence: '',
            insight: '',
            direction: '',
            inherited: '',
            falsification: '',
            claims: [],
            children: tree
          };
          const roots = board ? [mission] : [];
          const nodes = [];
          const width = 580;
          const height = 44;
          const gapX = 68;
          const gapY = 14;
          const pad = 28;
          let row = 0;
          const place = (node, depth) => {
            const children = node.children || [];
            if (!children.length) {
              const at = row;
              row += 1;
              nodes.push(Object.assign({}, node, { depth: depth, row: at }));
              return at;
            }
            const rows = children.map((child) => place(child, depth + 1));
            const at = (rows[0] + rows[rows.length - 1]) / 2;
            nodes.push(Object.assign({}, node, { depth: depth, row: at }));
            return at;
          };
          roots.forEach((node) => place(node, 0));
          let maxDepth = 0;
          nodes.forEach((node) => {
            node.x = pad + node.depth * (width + gapX);
            node.y = pad + node.row * (height + gapY);
            node.w = width;
            node.h = height;
            if (node.depth > maxDepth) maxDepth = node.depth;
          });
          let mapW = pad + (maxDepth + 1) * (width + gapX) + pad;
          let mapH = Math.max(pad * 2 + height, pad + row * (height + gapY));
          const open = this.researchSelected ? nodes.find((node) => node.id === this.researchSelected) : null;
          if (open) {
            const idea = this.researchIdeaOpen && this.researchIdeaParent === open.id;
            open.w = width;
            open.h = this.researchOpenHeight > height ? this.researchOpenHeight : (idea ? 220 : (open.goal ? 160 : 220));
            mapW = Math.max(mapW, open.x + open.w + pad);
            mapH = Math.max(mapH, open.y + open.h + pad);
          }
          const byId = {};
          nodes.forEach((node) => { byId[node.id] = node; });
          const edges = [];
          const anchor = height / 2;
          nodes.forEach((node) => {
            if (node.goal) return;
            const parent = byId[node.parent_id] || byId.mission;
            if (!parent) return;
            const x1 = parent.x + width;
            const y1 = parent.y + anchor;
            const x2 = node.x;
            const y2 = node.y + anchor;
            const bend = Math.max(28, (x2 - x1) / 2);
            edges.push({
              id: parent.id + '-' + node.id,
              d: 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + bend) + ' ' + y1 + ', ' + (x2 - bend) + ' ' + y2 + ', ' + x2 + ' ' + y2
            });
          });
          return {
            nodes: nodes,
            edges: edges,
            width: mapW,
            height: mapH
          };
        },
        researchNodes() {
          const out = [];
          const walk = (list) => {
            (list || []).forEach((node) => {
              out.push(node);
              walk(node.children);
            });
          };
          walk(this.researchBoard && this.researchBoard.tree);
          return out;
        },
        researchNodeIndex() {
          const byId = {};
          this.researchNodes.forEach((node) => { byId[node.id] = node; });
          return byId;
        },
        researchGroups() {
          const nodes = this.researchNodes;
          const testing = nodes.filter((node) => node.status === 'testing');
          const proposed = nodes.filter((node) => node.status === 'proposed');
          const byId = this.researchNodeIndex;
          const conclusions = ((this.researchBoard && this.researchBoard.answers) || []).map((answer) => byId[answer.id] || answer);
          const parked = nodes.filter((node) => node.status === 'parked');
          const results = nodes.filter((node) => node.status === 'refuted' || node.status === 'parked');
          const waiting = nodes.filter((node) => node.needs_review);
          if (!testing.length) {
            proposed.forEach((node) => {
              if (!waiting.some((item) => item.id === node.id)) waiting.push(node);
            });
          }
          return { testing: testing, proposed: proposed, parked: parked, conclusions: conclusions, results: results, waiting: waiting };
        },
        researchDashTabs() {
          const groups = this.researchGroups;
          return [
            { id: 'ideas', label: 'Ideas', count: groups.testing.length + groups.parked.length },
            { id: 'conclusions', label: 'Conclusions', count: groups.conclusions.length },
            { id: 'results', label: 'Results', count: groups.results.length }
          ];
        },
        researchDashItems() {
          const groups = this.researchGroups;
          if (this.researchDash === 'conclusions') return groups.conclusions;
          if (this.researchDash === 'results') return groups.results;
          return groups.testing.concat(groups.parked);
        },
        researchProgress() {
          const board = this.researchBoard;
          if (!board) return '';
          const groups = this.researchGroups;
          if (board.options_state === 'accepted') return 'Holding accepted options.';
          if (board.options_state === 'proposed') return 'Waiting for you to review the proposed options.';
          if (!board.active && !board.running) {
            return this.researchNodes.length ? 'This mission is off.' : 'Start the mission to propose the first ideas.';
          }
          if (groups.testing.length) return 'Still gathering evidence. Checking: ' + groups.testing[0].statement;
          if (board.phase === 'ideate') return 'The next pass will add ideas.';
          if (board.phase === 'test') return 'Reading sources.';
          if (board.phase === 'observe') return 'Watching for a next step.';
          if (board.running) return 'Working.';
          return 'Starting.';
        }
      },
      watch: {
        booting(now) {
          if (now || !this.authed || this.tab !== 'chat') return;
          this.scrollChat(true);
        },
        'settings.model_mode'(mode) {
          if (mode === 'cloud') this.settings.cloud_api_use = 'main';
        },
        'settings.cloud_api_use'(use) {
          if (use === 'consultant' && this.settings.model_mode === 'cloud') {
            this.settings.model_mode = 'local';
          }
        },
        messages: {
          handler() {
            if (this.tab === 'chat' && this.chatQuery.trim()) this.queueChatSearch(false);
            this.queueCitedFileCheck();
          },
          deep: true
        },
        live() {
          if (this.chatQuery.trim()) this.queueChatSearch(false);
          this.queueCitedFileCheck();
        },
        sending(now) {
          if (!now) this.queueCitedFileCheck();
        },
        projectId() {
          this.queueCitedFileCheck();
        },
        traceOpen: {
          handler() {
            if (this.chatQuery.trim()) this.queueChatSearch(false);
          },
          deep: true
        },
        projectForm: {
          handler() { this.rememberProjectForm(); },
          deep: true
        },
        researchSelected() {
          this.$nextTick(() => this.researchFitOpen());
        },
        researchIdeaOpen() {
          this.$nextTick(() => this.researchFitOpen());
        }
      },
      mounted() {
        window.addEventListener('hashchange', () => this.onHash());
        window.addEventListener('pointerdown', (event) => this.holdSelectRefresh(event), true);
        window.addEventListener('visibilitychange', () => {
          if (document.hidden || !this.authed) return;
          if (this.tab === 'chat' || this.tab === 'agents') this.refreshStatus(true).catch(function () {});
          if (this.tab !== 'agents') return;
          this.refreshLogs(true).catch(function () {});
          this.refreshLoop(true).catch(function () {});
        });
        window.addEventListener('mousedown', (event) => {
          if (!this.treeMenu || event.button !== 0) return;
          const menu = document.querySelector('.tree-menu');
          if (menu && menu.contains(event.target)) return;
          this.treeMenu = null;
        });
        window.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') this.treeMenu = null;
        });
        window.addEventListener('dragend', () => {
          treeDrag = null;
          this.treeOverKey = '';
        });
        this.syncHash();
        this.checkSession();
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then(function (regs) {
            if (!regs.length) return;
            Promise.all(regs.map(function (reg) { return reg.unregister(); })).then(function () {
              if (navigator.serviceWorker.controller) location.reload();
            });
          }).catch(function () {});
        }
      },
      methods: {
        md(src) {
          const project = this.currentProject;
          return renderMarkdown(src, project && project.folder_name ? project.folder_name : 'general');
        },
        syncHash() {
          let id = (location.hash || '#chat').replace('#', '');
          if (id === 'tools') {
            id = 'setup';
            if (location.hash !== '#setup') location.hash = 'setup';
          }
          const allowed = this.nav.some((item) => item.id === id) || id === 'compliance';
          this.tab = allowed ? id : 'chat';
        },
        onHash() {
          this.treeMenu = null;
          this.syncHash();
          this.mobileNav = false;
          if (this.authed) this.refreshTab();
        },
        setTab(id) {
          if (id !== 'compliance' && !this.canTab(id)) return;
          this.tab = id;
          this.mobileNav = false;
          this.refreshTab();
          if (location.hash !== '#' + id) location.hash = id;
        },
        toggleSidebar() {
          this.sidebarCollapsed = !this.sidebarCollapsed;
          localStorage.setItem('sidebarCollapsed', this.sidebarCollapsed ? '1' : '0');
        },
        async api(path, options) {
          const opts = options || {};
          const res = await fetch(path, {
            method: opts.method || 'GET',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
          });
          const data = await res.json().catch(function () { return {}; });
          if (res.status === 401) {
            if (!opts.quiet) this.authed = false;
            throw new Error(data.error || 'Unauthorized');
          }
          if (!res.ok) throw new Error(data.error || 'Request failed');
          return data;
        },
        async checkSession() {
          try {
            const data = await this.api('/api/session');
            this.authed = !!data.authed;
            this.passwordSet = !!data.password_set;
            this.currentUser = data.user || null;
            this.termsVersion = data.terms_version || '1';
            this.termsNeeded = !!data.authed && !data.terms_accepted;
            if (this.authed) await this.loadAll();
          } catch (error) {
            this.loginError = error.message;
          } finally {
            this.booting = false;
          }
        },
        async login() {
          this.loginError = '';
          try {
            const res = await fetch('/api/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: this.loginEmail, password: this.password })
            });
            const data = await res.json().catch(function () { return {}; });
            if (!res.ok) {
              this.loginError = data.error || 'Could not sign in.';
              return;
            }
            this.password = '';
            this.authed = true;
            this.currentUser = data.user || null;
            await this.loadAll();
            const session = await this.api('/api/session');
            this.termsVersion = session.terms_version || '1';
            this.termsNeeded = !session.terms_accepted;
          } catch (error) {
            this.loginError = 'Could not reach the server.';
          }
        },
        async logout() {
          try {
            await this.api('/api/logout', { method: 'POST', body: {} });
          } catch (error) {
            this.authed = false;
          }
          this.authed = false;
          this.currentUser = null;
          this.termsNeeded = false;
          this.mobileNav = false;
          this.stopPoll();
        },
        async loadAll() {
          const projects = await this.api('/api/projects');
          this.projects = projects.projects;
          if (this.projectId !== 0 && !this.projects.some((project) => project.id === this.projectId)) {
            this.projectId = 0;
          }
          if (this.canTab('setup')) {
            this.applySettings(await this.api('/api/setup'));
          }
          if (this.canTab('skills')) {
            this.skills = (await this.api('/api/skills')).skills;
          }
          const status = await this.api('/api/agents/status');
          this.agents = status.agents;
          this.parallelWork = !!status.parallel;
          if (this.canTab('workflows') || this.canTab('setup') || this.canTab('tasks')) {
            await this.loadUsers();
          }
          if (this.isAdmin()) this.resetUserEdit();
          if (!this.canTab(this.tab) && this.tab !== 'compliance') {
            const first = this.visibleNav()[0];
            if (first) this.setTab(first.id);
          }
          await this.refreshModelLoad();
          await this.refreshTab();
          this.startPoll();
        },
        isAdmin() {
          return !!(this.currentUser && this.currentUser.role === 'admin');
        },
        canTab(id) {
          if (this.isAdmin()) return true;
          return !!(this.currentUser && this.currentUser.privileges && this.currentUser.privileges[id]);
        },
        visibleNav() {
          return this.nav.filter((item) => this.canTab(item.id));
        },
        canReviewTask(task) {
          if (!task) return false;
          if (!task.workflow_run_id) return true;
          if (this.isAdmin()) return true;
          return !!(this.currentUser && Number(task.assignee_user_id) === Number(this.currentUser.id));
        },
        async loadUsers() {
          try {
            const data = await this.api('/api/users');
            this.users = data.users || [];
          } catch (error) {
            this.users = [];
          }
        },
        resetUserEdit() {
          this.userError = '';
          this.userEdit = { id: 0, name: '', email: '', password: '', admin: false, builtin: false, privileges: { chat: true, tasks: true, research: false, workflows: false, workspace: false, agents: false, skills: false, setup: false } };
        },
        editUser(person) {
          this.userError = '';
          this.userEdit = {
            id: person.id,
            name: person.name,
            email: person.email,
            password: '',
            admin: person.role === 'admin',
            builtin: !!person.builtin,
            privileges: Object.assign({}, person.privileges || {})
          };
        },
        async saveUser() {
          this.userError = '';
          const body = {
            name: this.userEdit.name,
            email: this.userEdit.email,
            password: this.userEdit.password,
            admin: !!this.userEdit.admin,
            privileges: this.userEdit.privileges
          };
          try {
            if (this.userEdit.id) {
              await this.api('/api/users/' + this.userEdit.id, { method: 'PATCH', body: body });
            } else {
              await this.api('/api/users', { method: 'POST', body: body });
            }
            this.resetUserEdit();
            await this.loadUsers();
          } catch (error) {
            this.userError = error.message || 'Could not save that person.';
          }
        },
        async deleteUser(person) {
          this.userError = '';
          try {
            await this.api('/api/users/' + person.id + '/delete', { method: 'POST', body: {} });
            if (this.userEdit.id === person.id) this.resetUserEdit();
            await this.loadUsers();
          } catch (error) {
            this.userError = error.message || 'Could not delete that person.';
          }
        },
        applySettings(payload) {
          this.settings = payload.settings || {};
          this.hardware = payload.hardware || null;
          if (this.settings.cloud_max_turns) this.settings.cloud_max_turns = Number(this.settings.cloud_max_turns);
          if (typeof this.settings.terms_accepted === 'boolean') {
            this.termsNeeded = !this.settings.terms_accepted;
          }
        },
        async refreshTab() {
          if (!this.authed) return;
          if (this.tab === 'chat') {
            this.stickToBottom = true;
            await this.reloadMessages();
          }
          if (this.tab === 'tasks') await this.reloadTasks();
          if (this.tab === 'research') await this.loadResearch();
          if (this.tab === 'workflows') await this.loadWorkflows();
          if (this.tab === 'workspace') await this.loadTree();
          if (this.tab === 'agents') {
            await this.refreshLogs();
            await this.refreshLoop();
            await this.refreshPendingActions();
          }
          if (this.tab === 'skills') {
            this.skills = (await this.api('/api/skills')).skills;
            this.ensureSkillSelection();
          }
          if (this.tab === 'setup') {
            this.loadUpdate();
            this.applySettings(await this.api('/api/setup'));
            await this.loadEmailAccounts();
            await this.loadFtpAccounts();
            await this.loadMcpServers();
            await this.loadOllamaModels();
          }
          if (this.tab === 'compliance') {
            await this.loadCompliance();
          }
          await this.refreshStatus();
        },
        async loadResearch() {
          this.researchError = '';
          if (!this.projectId) {
            this.researchMissions = [];
            this.researchBoard = null;
            return;
          }
          try {
            const data = await this.api('/api/research?project_id=' + this.projectId);
            this.researchMissions = (data.missions || []).map((mission) => {
              if (mission && typeof mission === 'object') {
                const name = mission.name || '';
                const title = String(mission.title || '').trim();
                return { name, title: title || name, active: !!mission.active };
              }
              const name = String(mission);
              return { name, title: name, active: false };
            }).filter((mission) => mission.name);
            if (!this.researchMissions.length) {
              this.researchSlug = '';
              this.researchBoard = null;
              return;
            }
            if (!this.researchMissions.some((mission) => mission.name === this.researchSlug)) {
              this.researchSlug = this.researchMissions[0].name;
            }
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          }
        },
        async loadResearchBoard(quiet) {
          if (!this.projectId || !this.researchSlug) return;
          try {
            const data = await this.api('/api/research/board?project_id=' + this.projectId + '&name=' + encodeURIComponent(this.researchSlug));
            this.researchBoard = data;
            if (this.researchDash === 'review') this.researchDash = 'ideas';
            const ids = this.researchMap.nodes.map((node) => node.id);
            if (this.researchSelected && !ids.includes(this.researchSelected)) {
              this.researchSelected = 0;
            }
            if (!this.researchDirectionFocused) {
              const node = this.researchMap.nodes.find((item) => item.id === this.researchSelected);
              this.researchDirection = node ? (node.direction || '') : '';
            }
          } catch (error) {
            if (!quiet) this.researchError = error.message;
          }
        },
        async openResearch(name) {
          this.researchSlug = name;
          this.researchSelected = 0;
          this.researchDirection = '';
          this.researchDash = 'ideas';
          this.researchBriefOpen = false;
          await this.loadResearchBoard();
        },
        async createResearch() {
          if (this.researchBusy || !this.projectId) return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            const data = await this.api('/api/research/mission', {
              method: 'POST',
              body: {
                project_id: this.projectId,
                title: this.researchForm.title,
                question: String(this.researchForm.question || '').trim(),
                scope: String(this.researchForm.limits || '').trim()
              }
            });
            this.researchForm = { title: '', question: '', limits: '' };
            this.researchFormOpen = false;
            this.researchSlug = data.name || '';
            await this.loadResearch();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async runResearch() {
          if (this.researchBusy || !this.researchSlug) return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/run', {
              method: 'POST',
              body: { project_id: this.projectId, name: this.researchSlug }
            });
            this.researchPoll = 0;
            await this.loadResearch();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        editResearchBrief() {
          if (!this.researchBoard) return;
          this.researchBriefQuestion = this.researchBoard.question || '';
          this.researchBriefScope = this.researchBoard.scope || '';
          this.researchBriefOpen = true;
        },
        async saveResearchBrief() {
          if (this.researchBusy || !this.researchSlug) return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/brief', {
              method: 'POST',
              body: {
                project_id: this.projectId,
                name: this.researchSlug,
                question: String(this.researchBriefQuestion || '').trim(),
                scope: String(this.researchBriefScope || '').trim()
              }
            });
            this.researchBriefOpen = false;
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async decideResearchOptions(decision) {
          if (this.researchBusy || !this.researchSlug) return;
          let note = '';
          if (decision === 'sendback') {
            note = window.prompt('What should change before the next options?', '') || '';
          }
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/options', {
              method: 'POST',
              body: { project_id: this.projectId, name: this.researchSlug, decision: decision, note: note }
            });
            await this.loadResearch();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async writeResearchOptions() {
          const board = this.researchBoard;
          const options = this.researchOptionCards;
          if (!board || !options.length || !this.researchSlug) return;
          const title = String(board.title || board.name || this.researchSlug);
          const lines = options.map((option, index) => (index + 1) + '. ' + option.title + ': ' + option.fit + (option.cost ? ' Cost: ' + option.cost : '') + (option.uncertain ? ' Still open: ' + option.uncertain : ''));
          const message = 'Write up the current options for the research mission "' + title + '".\n\nThe mission slug is ' + this.researchSlug + '. Read it with research_loop before you write. Cover the goal, the requirements, and these options:\n\n' + lines.join('\n') + '\n\nSave the write-up as a PDF in this project.';
          if (this.tab !== 'chat') this.setTab('chat');
          this.draft = message;
          this.fitComposer();
          if (this.chatLocked) return;
          await this.send();
        },
        async stopResearch() {
          if (this.researchBusy || !this.researchSlug) return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/stop', {
              method: 'POST',
              body: { project_id: this.projectId, name: this.researchSlug }
            });
            await this.loadResearch();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async deleteResearch() {
          if (this.researchBusy || !this.researchSlug) return;
          if (!window.confirm('Delete the research mission ' + this.researchSlug + '? The tree and its sources are removed.')) return;
          this.researchError = '';
          this.researchBusy = true;
          const slug = this.researchSlug;
          try {
            await this.api('/api/research/delete', {
              method: 'POST',
              body: { project_id: this.projectId, name: slug }
            });
            this.researchSlug = '';
            this.researchBoard = null;
            this.researchSelected = 0;
            await this.loadResearch();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async reviewResearch(decision, withDirection) {
          if (this.researchBusy || !this.researchSelected || this.researchSelected === 'mission') return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            const body = {
              project_id: this.projectId,
              name: this.researchSlug,
              id: this.researchSelected
            };
            if (decision) body.decision = decision;
            if (withDirection) body.direction = this.researchDirection;
            await this.api('/api/research/review', { method: 'POST', body });
            this.researchDirectionFocused = false;
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        researchCurrent() {
          return this.researchMap.nodes.find((node) => node.id === this.researchSelected) || null;
        },
        researchRunDisabled() {
          if (this.researchBusy || !this.researchSlug || !this.researchBoard) return true;
          if (this.researchBoard.running || this.researchBoard.waiting || this.researchBoard.idle) return true;
          return false;
        },
        researchDashEmpty() {
          if (this.researchDash === 'ideas') return 'No ideas yet.';
          if (this.researchDash === 'conclusions') return 'No answer with high confidence yet.';
          if (this.researchDash === 'results') return 'Nothing has been ruled out or parked yet.';
          return 'Nothing is waiting on you.';
        },
        async createResearchReport() {
          const board = this.researchBoard;
          const conclusions = this.researchGroups.conclusions;
          if (!board || !conclusions.length || !this.researchSlug) return;
          const title = String(board.title || board.name || this.researchSlug);
          const slug = String(this.researchSlug);
          const message = 'Write a report that summarizes all the findings in this project, from the research mission "' + title + '".\n\nThe mission slug is ' + slug + '. Read it with research_loop before you write. Cover the goal, the requirements, and every conclusion that held up.\n\nSave the report as a PDF in this project.';
          if (this.tab !== 'chat') this.setTab('chat');
          this.draft = message;
          this.fitComposer();
          if (this.chatLocked) return;
          await this.send();
        },
        async reviewResearchNode(id, decision) {
          const node = this.researchNodes.find((item) => item.id === id);
          if (!node) return;
          this.researchSelected = id;
          if (!this.researchDirectionFocused) this.researchDirection = node.direction || '';
          await this.reviewResearch(decision);
        },
        researchNodeOpen(node) {
          return !!node && this.researchSelected === node.id;
        },
        researchFitOpen() {
          if (!this.researchSelected) {
            if (this.researchOpenHeight) this.researchOpenHeight = 0;
            return;
          }
          const el = document.querySelector('.research-node.is-open');
          if (!el) return;
          const hit = el.querySelector('.research-node-hit');
          const body = el.querySelector('.research-node-body');
          const needed = Math.ceil((hit ? hit.offsetHeight : 0) + (body ? body.scrollHeight : 0) + 36);
          if (needed > 96 && Math.abs(needed - this.researchOpenHeight) > 4) this.researchOpenHeight = needed;
        },
        selectResearchNode(node) {
          if (this.researchSelected === node.id) {
            this.researchIdeaOpen = false;
            this.researchIdeaText = '';
            this.researchSelected = 0;
            this.researchOpenHeight = 0;
            this.researchError = '';
            return;
          }
          this.researchIdeaOpen = false;
          this.researchSelected = node.id;
          if (!this.researchDirectionFocused) this.researchDirection = node.direction || '';
          this.researchStatement = node.statement || '';
          this.researchError = '';
        },
        researchBranchTitle(item) {
          const byId = this.researchNodeIndex;
          let node = byId[item.id];
          if (!node || !node.parent_id) return '';
          let guard = 0;
          while (node && node.parent_id && byId[node.parent_id] && guard < 20) {
            node = byId[node.parent_id];
            guard += 1;
          }
          return node && node.id !== item.id ? (node.statement || '') : '';
        },
        researchAncestorParked(item) {
          if (!item || item.goal || item.id === 'mission') return false;
          const byId = this.researchNodeIndex;
          let node = byId[item.id];
          let guard = 0;
          while (node && node.parent_id && byId[node.parent_id] && guard < 40) {
            node = byId[node.parent_id];
            guard += 1;
            if (node.status === 'parked') return true;
          }
          return false;
        },
        beginResearchEdit(item) {
          this.researchEditId = item.id;
          this.researchEditText = item.statement || '';
          this.researchError = '';
        },
        async saveResearchWording(id, text) {
          if (this.researchBusy || !id || id === 'mission') return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/review', {
              method: 'POST',
              body: {
                project_id: this.projectId,
                name: this.researchSlug,
                id: id,
                statement: text
              }
            });
            this.researchEditId = 0;
            this.researchStatement = text;
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        async saveResearchNode(node) {
          if (this.researchBusy || !node || !node.id || node.id === 'mission') return;
          this.researchError = '';
          this.researchBusy = true;
          try {
            const body = {
              project_id: this.projectId,
              name: this.researchSlug,
              id: node.id,
              direction: this.researchDirection,
              statement: this.researchStatement
            };
            await this.api('/api/research/review', { method: 'POST', body });
            this.researchDirectionFocused = false;
            this.researchIdeaOpen = false;
            this.researchSelected = 0;
            this.researchOpenHeight = 0;
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        startResearchIdea(node) {
          const id = node && node.goal ? 'mission' : (node ? node.id : 'mission');
          this.researchSelected = id;
          this.researchIdeaParent = id;
          this.researchIdeaText = '';
          this.researchIdeaOpen = true;
          this.researchError = '';
          if (node && !this.researchDirectionFocused) this.researchDirection = node.direction || '';
          this.researchStatement = node ? (node.statement || '') : '';
        },
        closeResearchIdea() {
          this.researchIdeaOpen = false;
          this.researchIdeaText = '';
          this.researchError = '';
        },
        async saveResearchIdea() {
          if (this.researchBusy || !this.researchSlug) return;
          const text = String(this.researchIdeaText || '').trim();
          if (text === '') {
            this.researchError = 'Write the idea.';
            return;
          }
          const parent = this.researchIdeaParent === 'mission' ? 0 : Number(this.researchIdeaParent) || 0;
          if (parent === 0 && text.split(/\s+/).filter(Boolean).length > 4) {
            this.researchError = 'A direction title is one to four words.';
            return;
          }
          this.researchError = '';
          this.researchBusy = true;
          try {
            await this.api('/api/research/idea', {
              method: 'POST',
              body: {
                project_id: this.projectId,
                name: this.researchSlug,
                parent_id: parent,
                statement: text
              }
            });
            this.researchIdeaOpen = false;
            this.researchIdeaText = '';
            await this.loadResearchBoard();
          } catch (error) {
            this.researchError = error.message;
          } finally {
            this.researchBusy = false;
          }
        },
        openResearchAsk(item) {
          if (!item) return;
          this.researchAsk = { id: item.id || 0, statement: item.statement || '' };
          this.researchAskLog = [];
          this.researchAskText = '';
          this.researchAskError = '';
        },
        closeResearchAsk() {
          this.researchAsk = null;
          this.researchAskLog = [];
          this.researchAskText = '';
          this.researchAskError = '';
        },
        async sendResearchAsk() {
          const text = this.researchAskText.trim();
          if (!text || this.researchAskBusy || !this.researchAsk) return;
          const id = this.researchAsk.id;
          const history = this.researchAskLog.map((turn) => ({ role: turn.role, text: turn.text }));
          this.researchAskLog.push({ role: 'user', text: text });
          this.researchAskText = '';
          this.researchAskError = '';
          this.researchAskBusy = true;
          try {
            const data = await this.api('/api/research/ask', {
              method: 'POST',
              body: {
                project_id: this.projectId,
                name: this.researchSlug,
                id: id,
                message: text,
                history: history
              }
            });
            if (!this.researchAsk || this.researchAsk.id !== id) return;
            this.researchAskLog.push({ role: 'assistant', text: data.reply || '' });
          } catch (error) {
            if (!this.researchAsk || this.researchAsk.id !== id) return;
            this.researchAskError = error.message;
          } finally {
            if (!this.researchAsk || this.researchAsk.id === id) this.researchAskBusy = false;
          }
        },
        openResearchTree() {
          this.researchTreeOpen = true;
          this.$nextTick(() => {
            const board = this.$refs.researchCanvas;
            const map = this.researchMap;
            const nodes = map.nodes || [];
            if (!board || !nodes.length) return;
            let minX = Infinity;
            let minY = Infinity;
            let maxX = 0;
            let maxY = 0;
            nodes.forEach((node) => {
              minX = Math.min(minX, node.x);
              minY = Math.min(minY, node.y);
              maxX = Math.max(maxX, node.x + node.w);
              maxY = Math.max(maxY, node.y + node.h);
            });
            const contentW = Math.max(1, maxX - minX);
            const contentH = Math.max(1, maxY - minY);
            const availW = Math.max(1, board.clientWidth - 80);
            const availH = Math.max(1, board.clientHeight - 80);
            const fit = Math.min(availW / contentW, availH / contentH);
            const steps = [1, 0.85, 0.7, 0.55, 0.4];
            let zoom = 0.4;
            if (fit >= 1) {
              zoom = 1;
            } else {
              for (let i = 0; i < steps.length; i++) {
                if (steps[i] <= fit + 0.001) {
                  zoom = steps[i];
                  break;
                }
              }
            }
            this.researchZoom = zoom;
            this.$nextTick(() => {
              const cx = (minX + maxX) / 2;
              const cy = (minY + maxY) / 2;
              board.scrollLeft = Math.max(0, cx * zoom - board.clientWidth / 2);
              board.scrollTop = Math.max(0, cy * zoom - board.clientHeight / 2);
            });
          });
        },
        selectResearchNodeId(id) {
          const node = this.researchMap.nodes.find((item) => item.id === id);
          if (!node) return;
          this.researchTreeOpen = true;
          this.researchIdeaOpen = false;
          this.researchSelected = node.id;
          if (!this.researchDirectionFocused) this.researchDirection = node.direction || '';
          this.researchStatement = node.statement || '';
          this.researchError = '';
          this.$nextTick(() => {
            const board = this.$refs.researchCanvas;
            const placed = this.researchMap.nodes.find((item) => item.id === id);
            if (!board || !placed) return;
            const zoom = this.researchZoom || 1;
            board.scrollLeft = Math.max(0, placed.x * zoom - 48);
            board.scrollTop = Math.max(0, placed.y * zoom - 48);
          });
        },
        researchPanStart(event) {
          if (event.button !== 0) return;
          if (event.target.closest('.research-node, button, a, input, textarea')) return;
          const board = this.$refs.researchCanvas;
          if (!board) return;
          this.researchPanning = {
            x: event.clientX,
            y: event.clientY,
            left: board.scrollLeft,
            top: board.scrollTop,
            id: event.pointerId,
            moved: false
          };
          board.setPointerCapture(event.pointerId);
        },
        researchPanMove(event) {
          if (!this.researchPanning || this.researchPanning.id !== event.pointerId) return;
          const board = this.$refs.researchCanvas;
          if (!board) return;
          const dx = event.clientX - this.researchPanning.x;
          const dy = event.clientY - this.researchPanning.y;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) this.researchPanning.moved = true;
          board.scrollLeft = this.researchPanning.left - dx;
          board.scrollTop = this.researchPanning.top - dy;
        },
        researchPanEnd(event) {
          if (this.researchPanning && event && this.researchPanning.id !== event.pointerId) return;
          const click = event && event.type === 'pointerup' && this.researchPanning && !this.researchPanning.moved;
          this.researchPanning = null;
          if (!click || !this.researchSelected) return;
          this.researchIdeaOpen = false;
          this.researchIdeaText = '';
          this.researchSelected = 0;
          this.researchOpenHeight = 0;
          this.researchError = '';
        },
        async onProjectChange() {
          localStorage.setItem('projectId', String(this.projectId || 0));
          this.messages = [];
          this.awaitingModel = false;
          this.stickToBottom = true;
          this.attachments = [];
          this.clearFilePreview();
          this.filePath = '';
          this.fileName = '';
          this.fileRel = '';
          this.fileIsDir = false;
          this.fileContent = '';
          this.fileEditing = false;
          this.fileError = '';
          this.showingSearch = false;
          this.chatQuery = '';
          this.chatHits = 0;
          this.chatHitIndex = 0;
          this.compressError = '';
          this.live = '';
          this.liveDetail = { thinking: [], tools: [] };
          this.researchSlug = '';
          this.researchBoard = null;
          this.researchMissions = [];
          this.researchSelected = 0;
          this.researchError = '';
          this.researchFormOpen = false;
          this.researchTreeOpen = false;
          this.researchDash = 'ideas';
          this.replyId = null;
          this.streamError = '';
          clearTimeout(this._chatSearchTimer);
          await this.refreshTab();
        },
        chooseProject(id) {
          const next = Number(id) || 0;
          const same = (this.projectId || 0) === next;
          this.mobileNav = false;
          if (same) {
            if (this.tab !== 'chat') this.setTab('chat');
            return;
          }
          this.projectId = next;
          if (this.tab !== 'chat') {
            this.tab = 'chat';
            if (location.hash !== '#chat') location.hash = 'chat';
          }
          this.onProjectChange();
        },
        openProjectModal() {
          this.projectError = '';
          this.restoreProjectForm();
          this.projectModal = true;
          this.mobileNav = false;
        },
        blankProjectForm() {
          return { name: '', description: '', goals: '', limitations: '', role: '' };
        },
        rememberProjectForm() {
          const form = this.projectForm || {};
          const fields = ['name', 'description', 'goals', 'limitations', 'role'];
          const empty = fields.every((key) => !String(form[key] || '').trim());
          try {
            if (empty) {
              sessionStorage.removeItem('danaco.projectDraft');
              return;
            }
            sessionStorage.setItem('danaco.projectDraft', JSON.stringify({ savedAt: Date.now(), form: {
              name: String(form.name || ''),
              description: String(form.description || ''),
              goals: String(form.goals || ''),
              limitations: String(form.limitations || ''),
              role: String(form.role || '')
            } }));
          } catch (error) {}
        },
        restoreProjectForm() {
          try {
            const raw = sessionStorage.getItem('danaco.projectDraft');
            if (!raw) return;
            const saved = JSON.parse(raw);
            const age = Date.now() - Number(saved && saved.savedAt);
            if (!saved || !saved.form || !Number.isFinite(age) || age > 2 * 60 * 60 * 1000) {
              sessionStorage.removeItem('danaco.projectDraft');
              return;
            }
            const form = saved.form;
            this.projectForm = {
              name: String(form.name || ''),
              description: String(form.description || ''),
              goals: String(form.goals || ''),
              limitations: String(form.limitations || ''),
              role: String(form.role || '')
            };
          } catch (error) {
            try { sessionStorage.removeItem('danaco.projectDraft'); } catch (ignore) {}
          }
        },
        clearProjectForm() {
          this.projectForm = this.blankProjectForm();
          this.projectError = '';
          try { sessionStorage.removeItem('danaco.projectDraft'); } catch (error) {}
        },
        cancelProjectModal() {
          this.clearProjectForm();
          this.projectModal = false;
        },
        openProjectEdit(project) {
          this.projectEdit = project;
          this.projectEditName = project.name;
          this.projectEditError = '';
          this.projectFolderChoice = false;
          this.mobileNav = false;
        },
        closeProjectEdit() {
          this.projectEdit = null;
          this.projectFolderChoice = false;
        },
        async renameProject() {
          if (!this.projectEdit || this.projectFolderChoice) return;
          this.projectEditError = '';
          const previous = this.projectEdit;
          try {
            const data = await this.api('/api/projects/' + this.projectEdit.id + '/rename', {
              method: 'POST',
              body: { name: this.projectEditName }
            });
            const next = data.project;
            const index = this.projects.findIndex((item) => item.id === next.id);
            if (index >= 0) this.projects.splice(index, 1, next);
            this.projects.sort((a, b) => a.name.localeCompare(b.name));
            if (previous && next && this.fileScope === 'project' && this.fileFolder === previous.folder_name && next.folder_name && next.folder_name !== previous.folder_name) {
              if (this.fileName === previous.folder_name + '_desc.md') this.fileName = 'PROJECT.md';
              if (this.fileRel === 'wiki/' + previous.folder_name + '_desc.md') this.fileRel = 'wiki/PROJECT.md';
              if (typeof this.filePath === 'string' && this.filePath.indexOf(previous.folder_name + '/') === 0) {
                this.filePath = next.folder_name + this.filePath.slice(previous.folder_name.length);
                this.filePath = this.filePath.replace('wiki/' + previous.folder_name + '_desc.md', 'wiki/PROJECT.md');
              }
              this.fileFolder = next.folder_name;
            }
            this.closeProjectEdit();
            await this.loadTree();
          } catch (error) {
            this.projectEditError = error.message;
          }
        },
        deleteProject() {
          if (!this.projectEdit) return;
          this.projectEditError = '';
          this.projectFolderChoice = true;
        },
        async confirmDeleteProject(removeFolder) {
          const project = this.projectEdit;
          if (!project) return;
          this.projectEditError = '';
          try {
            await this.api('/api/projects/' + project.id + '/delete', { method: 'POST', body: { folder: !!removeFolder } });
            this.projects = this.projects.filter((item) => item.id !== project.id);
            this.closeProjectEdit();
            if (this.projectId === project.id) {
              this.projectId = 0;
              await this.onProjectChange();
            }
          } catch (error) {
            this.projectEditError = error.message;
          }
        },
        projectBrief() {
          const form = this.projectForm;
          const description = String(form.description || '').trim();
          const goals = String(form.goals || '').trim();
          const limitations = String(form.limitations || '').trim();
          const role = String(form.role || '').trim();
          const parts = [];
          if (goals) parts.push('Intended goals and outcomes:\n' + goals);
          if (limitations) parts.push('Limitations:\n' + limitations);
          if (role) parts.push('Your role in this project:\n' + role);
          let text = 'We are now starting a new project.';
          if (description) text += ' ' + description;
          if (parts.length) text += '\n\n' + parts.join('\n\n');
          text += '\n\nAsk me simple questions to help me outline the project systematically';
          return text;
        },
        async createProject() {
          this.projectError = '';
          try {
            const data = await this.api('/api/projects', { method: 'POST', body: this.projectForm });
            this.projects.push(data.project);
            this.projects.sort((a, b) => a.name.localeCompare(b.name));
            this.steerText = '';
            if (this.sending) this.stopRun();
            this.projectId = data.project.id;
            this.projectModal = false;
            this.live = '';
            this.liveAgent = 'orchestrator';
            this.streamError = '';
            this.draft = '';
            this.attachments = [];
            if (this.tab !== 'chat') this.setTab('chat');
            this.projectOpener = {
              projectId: data.project.id,
              text: this.projectBrief(),
              saved: false
            };
            this.clearProjectForm();
            await this.persistProjectOpener();
            await this.onProjectChange();
            await this.refreshModelLoad();
            await this.maybeSendProjectOpener();
          } catch (error) {
            this.projectError = error.message;
          }
        },
        contextWindow() {
          const total = this.context.total || 0;
          if (total <= 0) return 0;
          return Math.max(256, Math.floor(total * 0.8));
        },
        contextFull() {
          const window = this.contextWindow();
          return window > 0 && (this.context.used || 0) >= window;
        },
        contextDash() {
          const length = 2 * Math.PI * 14.75;
          const window = this.contextWindow();
          const ratio = window > 0 ? Math.min(1, (this.context.used || 0) / window) : 0;
          return (ratio * length) + ' ' + length;
        },
        contextTip() {
          const used = Math.round(this.context.used || 0).toLocaleString();
          const total = Math.round(this.context.total || 0).toLocaleString();
          return used + ' / ' + total + ' tokens';
        },
        async compressContext() {
          if (this.compressing || this.compressArmed) return;
          this.compressing = true;
          this.compressError = '';
          this.compressNote = '';
          let deferred = false;
          try {
            const data = await this.api('/api/context/compress', { method: 'POST', body: { project_id: this.projectId || 0 } });
            this.context = { used: Number(data.used) || 0, total: Number(data.total) || 0 };
            if (data.deferred) {
              deferred = true;
              this.compressArmed = true;
              this.compressNote = 'The current action will finish first. Compression runs after that, and the work continues.';
              return;
            }
            await this.reloadMessages();
          } catch (error) {
            this.compressError = error.message;
          } finally {
            this.compressing = false;
            if (!deferred) this.compressArmed = false;
            if (!this.sending && !this.compressArmed && this.steerText) {
              const next = this.steerText;
              this.steerText = '';
              await this.runChat(next);
            }
          }
        },
        async clearContext() {
          if (this.clearingContext || this.compressing) return;
          if (!window.confirm('Clear this chat and start fresh? The conversation is removed. Wiki notes stay. This cannot be undone.')) return;
          this.clearingContext = true;
          this.compressError = '';
          this.compressNote = '';
          try {
            await this.api('/api/context/clear', { method: 'POST', body: { project_id: this.projectId || 0 } });
            this.messages = [];
            this.live = '';
            this.liveDetail = { thinking: [], tools: [] };
            this.streamError = '';
            this.context = { used: 0, total: this.context.total || 0 };
            window.location.reload();
          } catch (error) {
            this.compressError = error.message;
            this.clearingContext = false;
          }
        },
        agentBusy(agent) {
          return !!agent && (agent.status === 'thinking' || agent.status === 'executing_tool');
        },
        agentWork(agent) {
          if (!agent) return '';
          if (agent.status === 'inactive') return agent.note || 'Inactive';
          if (agent.status === 'idle') return 'Waiting';
          if (this.agentBusy(agent)) return this.agentProject(agent);
          const log = this.logLatest[agent.name] || this.logs.find((item) => item.agent_name === agent.name);
          if (!log) return agent.label;
          return this.logPreview(log.content);
        },
        agentProject(agent) {
          if (!agent || !agent.project_id) return '';
          return this.projectName(agent.project_id);
        },
        workLine(agent) {
          const label = this.agentLabel(agent && agent.name);
          let project = agent && agent.project_label ? agent.project_label : this.agentProject(agent);
          if (!project && this.delegation && agent && this.delegation.agent === agent.name) project = this.delegation.project || '';
          project = String(project || '').trim();
          if (!project || project.toLowerCase() === 'general') return label + ' is working';
          return label + ' is working on project: ' + project;
        },
        syncDelegation() {
          const hint = this.delegation;
          if (!hint || !hint.agent) return;
          const agent = this.agents.find((item) => item.name === hint.agent);
          if (agent && this.agentBusy(agent)) {
            hint.seen = true;
            return;
          }
          if (hint.seen || Date.now() - (hint.at || 0) > 4000) this.delegation = null;
        },
        logProject(log) {
          if (!log || !log.project_id) return '';
          return this.projectName(log.project_id);
        },
        pickLogAgent(name) {
          this.logAgent = this.logAgent === name ? '' : name;
          this.refreshLogs();
        },
        openProviderSetup() {
          this.setTab('setup');
          this.$nextTick(() => {
            const box = document.getElementById('provider-box');
            const field = document.getElementById('provider-key');
            if (box) box.scrollIntoView({ block: 'center' });
            if (field) field.focus();
          });
        },
        loopKind(type) {
          if (type === 'model') return 'Model';
          if (type === 'retry') return 'Retry';
          if (type === 'filter') return 'Filter';
          if (type === 'steer') return 'Steer';
          if (type === 'tool') return 'Tool';
          if (type === 'context') return 'Context';
          if (type === 'stop') return 'Stop';
          if (type === 'process') return 'Process';
          return type || 'Note';
        },
        logKind(type) {
          if (type === 'tool_call') return 'Tool';
          if (type === 'thinking') return 'Thinking';
          if (type === 'output') return 'Result';
          if (type === 'error') return 'Error';
          if (type === 'stop') return 'Stop';
          return type || 'Note';
        },
        logPreview(text) {
          const line = String(text || '').replace(/\s+/g, ' ').trim();
          if (!line) return 'Empty';
          return line.length > 96 ? line.slice(0, 96) + '…' : line;
        },
        toggleLog(id) {
          this.openLogs = Object.assign({}, this.openLogs, { [id]: !this.openLogs[id] });
        },
        scheduledRaw(msg) {
          if (!msg) return '';
          const text = String(msg.content || '').trim();
          if (msg.agent_name === 'task' || text.startsWith('Scheduled task:')) return text;
          if (!text.startsWith('{')) return '';
          try {
            const data = JSON.parse(text);
            const inner = String(data && data.content || '').trim();
            if (inner.startsWith('Scheduled task:')) return inner;
          } catch (error) {
            return '';
          }
          return '';
        },
        scheduledCard(title, text) {
          const name = String(title || '').trim();
          if (!name) return null;
          const projectId = Number(this.projectId) || 0;
          const body = String(text || '').split('\n').slice(1).join('\n').trim();
          const matches = (this.tasks || []).filter((task) => {
            if (String(task.title || '').trim() !== name) return false;
            return !projectId || Number(task.project_id) === projectId;
          });
          if (!matches.length) return null;
          matches.sort((a, b) => {
            const aBody = body && String(a.description || '').trim() === body ? 1 : 0;
            const bBody = body && String(b.description || '').trim() === body ? 1 : 0;
            if (aBody !== bBody) return bBody - aBody;
            const aRun = a.status === 'in_progress' ? 1 : 0;
            const bRun = b.status === 'in_progress' ? 1 : 0;
            if (aRun !== bRun) return bRun - aRun;
            return b.id - a.id;
          });
          return matches[0];
        },
        scheduledText(msg) {
          const text = this.scheduledRaw(msg);
          if (!text) return '';
          const first = text.split('\n')[0].replace(/^Scheduled task:\s*/, '').trim();
          const numbered = first.match(/^#(\d+)\s+/);
          let id = numbered ? numbered[1] : '';
          if (!id) {
            const task = this.scheduledCard(first, text);
            if (task) id = String(task.id);
          }
          return id ? ('Task #' + id + ' started in the background') : 'Task started in the background';
        },
        agentLabel(name, markCpu) {
          let label = '';
          if (name === 'scheduler') label = 'Task manager';
          else if (name === 'orchestrator' || name === 'assistant') label = 'Main agent';
          else {
            const text = String(name || '');
            if (!text) return '';
            label = text.charAt(0).toUpperCase() + text.slice(1);
          }
          if (markCpu && (name === 'orchestrator' || name === 'assistant' || name === 'scheduler')) return label + ' (CPU)';
          return label;
        },
        queueChatSearch(scrollFirst) {
          clearTimeout(this._chatSearchTimer);
          const scroll = scrollFirst === true;
          this._chatSearchTimer = setTimeout(() => {
            this.$nextTick(() => this.markChatHits(scroll));
          }, scroll ? 160 : 40);
        },
        markChatHits(scrollFirst) {
          const root = this.$refs.transcript;
          if (!root) {
            this.chatHits = 0;
            this.chatHitIndex = 0;
            return;
          }
          root.querySelectorAll('mark.chat-hit').forEach((mark) => {
            mark.replaceWith(document.createTextNode(mark.textContent || ''));
          });
          root.normalize();
          const query = this.chatQuery.trim();
          if (!query) {
            this.chatHits = 0;
            this.chatHitIndex = 0;
            return;
          }
          const needle = query.toLowerCase();
          const nodes = [];
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode();
          while (node) {
            nodes.push(node);
            node = walker.nextNode();
          }
          nodes.forEach((textNode) => {
            const source = textNode.nodeValue || '';
            const lower = source.toLowerCase();
            if (!lower.includes(needle)) return;
            const frag = document.createDocumentFragment();
            let cursor = 0;
            let found = lower.indexOf(needle);
            while (found !== -1) {
              if (found > cursor) frag.appendChild(document.createTextNode(source.slice(cursor, found)));
              const mark = document.createElement('mark');
              mark.className = 'chat-hit';
              mark.textContent = source.slice(found, found + query.length);
              frag.appendChild(mark);
              cursor = found + query.length;
              found = lower.indexOf(needle, cursor);
            }
            if (cursor < source.length) frag.appendChild(document.createTextNode(source.slice(cursor)));
            textNode.parentNode.replaceChild(frag, textNode);
          });
          const marks = root.querySelectorAll('mark.chat-hit');
          this.chatHits = marks.length;
          if (!marks.length) {
            this.chatHitIndex = 0;
            return;
          }
          if (scrollFirst || this.chatHitIndex >= marks.length) this.chatHitIndex = 0;
          this.paintChatHit(!!scrollFirst);
        },
        paintChatHit(scroll) {
          const root = this.$refs.transcript;
          if (!root) return;
          const marks = root.querySelectorAll('mark.chat-hit');
          marks.forEach((mark, index) => mark.classList.toggle('is-current', index === this.chatHitIndex));
          const current = marks[this.chatHitIndex];
          if (!scroll || !current) return;
          this.stickToBottom = false;
          current.scrollIntoView({ block: 'center', behavior: 'smooth' });
        },
        clearChatSearch() {
          this.chatQuery = '';
          clearTimeout(this._chatSearchTimer);
          this.$nextTick(() => this.markChatHits(false));
        },
        stepChatHit(dir) {
          clearTimeout(this._chatSearchTimer);
          this.$nextTick(() => {
            this.markChatHits(false);
            if (!this.chatHits) return;
            this.chatHitIndex = (this.chatHitIndex + dir + this.chatHits) % this.chatHits;
            this.paintChatHit(true);
          });
        },
        localReply(msg) {
          if (!msg || msg.role !== 'assistant' || msg.failed || Number(msg.id) > 0) return false;
          const id = String(msg.id);
          if (id.indexOf('streaming-') !== 0 && id.indexOf('live-') !== 0) return false;
          const detail = msg.detail || {};
          return !!(msg.content || (detail.thinking || []).length || (detail.tools || []).length);
        },
        openDraft(rows) {
          for (let i = rows.length - 1; i >= 0; i--) {
            const msg = rows[i];
            if (msg.role === 'user') return null;
            if (msg.role === 'assistant' && Number(msg.id) > 0) return msg;
          }
          return null;
        },
        async reloadMessages() {
          const data = await this.api('/api/messages?project_id=' + (this.projectId || 0));
          const incoming = Array.isArray(data.messages) ? data.messages : [];
          const known = {};
          this.messages.forEach((msg) => {
            if (Number(msg.id) > 0) known[msg.id] = true;
          });
          const localUsers = this.messages.filter((msg) => {
            const id = String(msg.id || '');
            return msg.role === 'user' && id.indexOf('local-') === 0 && id !== 'local-opener';
          });
          const kept = this.messages.filter((msg) => this.localReply(msg));
          let lastUser = 0;
          incoming.forEach((msg) => {
            if (msg.role === 'user' && Number(msg.id) > lastUser) lastUser = Number(msg.id);
          });
          const saved = incoming.some((msg) => msg.role === 'assistant' && Number(msg.id) > lastUser);
          const finished = this.streamEnded && !this.streamError && saved;
          this.messages = incoming;
          const fresh = [];
          incoming.forEach((msg) => {
            if (msg.role === 'user' && Number(msg.id) > 0 && !known[msg.id]) fresh.push(msg);
          });
          localUsers.forEach((msg) => {
            const text = String(msg.content || '');
            const index = fresh.findIndex((row) => String(row.content || '') === text);
            if (index >= 0) fresh.splice(index, 1);
            else this.messages.push(msg);
          });
          const draft = this.openDraft(incoming);
          const serverReply = draft ? String(draft.content || '') : '';
          if (finished) {
            this.replyId = null;
          } else {
            const local = kept[kept.length - 1] || null;
            if (draft && (this.sending || local)) {
              if (local) {
                const localText = String(local.content || '');
                const savedText = String(draft.content || '');
                if (localText.length > savedText.length) draft.content = localText;
                const localThinking = (local.detail && local.detail.thinking) || [];
                const localTools = (local.detail && local.detail.tools) || [];
                if ((localThinking.length || localTools.length) && (localText.length > savedText.length || !draft.detail)) {
                  draft.detail = local.detail;
                }
                draft.agent_name = local.agent_name || draft.agent_name;
              }
              this.replyId = draft.id;
              if (this.sending && String(this.live || '').length > String(draft.content || '').length) this.holdReply();
            } else if (local) {
              kept.forEach((msg) => this.messages.push(msg));
              if (this.sending) this.replyId = local.id;
            }
          }
          this.applyUnsavedReply(serverReply);
          if (this.messages.some((msg) => this.scheduledRaw(msg))) await this.reloadTasks();
          if (data.context) this.context = { used: Number(data.context.used) || 0, total: Number(data.context.total) || 0 };
          let parked = '';
          if (this.compressArmed && data.compressing === false && !this.sending && !this.compressing) {
            this.compressArmed = false;
            parked = this.steerText;
            this.steerText = '';
          }
          const pending = this.projectOpener;
          if (pending && pending.projectId === (this.projectId || 0) && !this.messages.length) {
            this.messages.push({ id: 'local-opener', role: 'user', agent_name: 'human', content: pending.text });
          }
          this.scrollChat();
          if (parked) await this.runChat(parked);
        },
        async persistProjectOpener() {
          const pending = this.projectOpener;
          if (!pending || pending.saved || pending.saving) return;
          if ((this.projectId || 0) !== pending.projectId) return;
          pending.saving = true;
          try {
            await this.api('/api/messages', { method: 'POST', body: { project_id: pending.projectId, message: pending.text } });
            pending.saved = true;
          } catch (error) {
            if (this.tab === 'chat') this.streamError = error.message;
          } finally {
            pending.saving = false;
          }
        },
        async maybeSendProjectOpener() {
          const pending = this.projectOpener;
          if (!pending || this.sending) return;
          if ((this.projectId || 0) !== pending.projectId) return;
          await this.persistProjectOpener();
          if (this.projectOpener !== pending || !pending.saved) return;
          if (this.tab !== 'chat') return;
          if (!this.modelLoad || this.modelLoad.ready !== true) await this.refreshModelLoad();
          if (this.projectOpener !== pending || this.sending || !this.modelLoad || this.modelLoad.ready !== true) return;
          if (this.showModelLoader) return;
          if ((this.projectId || 0) !== pending.projectId || this.tab !== 'chat') return;
          this.projectOpener = null;
          await this.runChat(pending.text, { saved: true });
        },
        scrollChat(force) {
          if (force) this.stickToBottom = true;
          if (!this.stickToBottom) return;
          const generation = ++scrollGeneration;
          const pin = (left) => {
            if (generation !== scrollGeneration || !this.stickToBottom) return;
            const el = this.$refs.transcript;
            if (!el) {
              if (left > 0) this.$nextTick(() => pin(left - 1));
              return;
            }
            this.chatAutoScrolling = true;
            el.scrollTop = el.scrollHeight;
            this.chatAutoScrolling = false;
            const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (left > 0 && (el.clientHeight === 0 || gap > 2)) requestAnimationFrame(() => pin(left - 1));
          };
          this.$nextTick(() => pin(8));
        },
        onTranscriptScroll() {
          if (this.chatAutoScrolling) return;
          const el = this.$refs.transcript;
          if (!el) return;
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          this.stickToBottom = gap < 64;
        },
        async onAttach(event) {
          const input = event.target;
          const files = [...input.files];
          input.value = '';
          if (!files.length) return;
          this.streamError = '';
          for (const file of files) {
            const body = new FormData();
            body.append('project_id', String(this.projectId || 0));
            body.append('file', file);
            try {
              const res = await fetch('/api/workspace/upload', { method: 'POST', body: body });
              const data = await res.json().catch(function () { return {}; });
              if (res.status === 401) {
                this.authed = false;
                return;
              }
              if (!res.ok) throw new Error(data.error || 'Could not upload the file.');
              this.attachments.push({ name: data.name, path: data.path });
            } catch (error) {
              this.streamError = error.message || 'Could not upload the file.';
            }
          }
        },
        removeAttachment(file) {
          this.attachments = this.attachments.filter((item) => item.path !== file.path);
        },
        fitComposer() {
          this.$nextTick(() => {
            const el = this.$refs.composer;
            if (!el) return;
            const min = 42;
            el.style.height = min + 'px';
            const limit = 160;
            const full = el.scrollHeight;
            el.style.height = Math.min(Math.max(full, min), limit) + 'px';
            el.style.overflowY = full > limit ? 'auto' : 'hidden';
          });
        },
        async send() {
          if (this.chatLocked) return;
          this.projectOpener = null;
          if (!this.draft.trim() && !this.attachments.length) return;
          let message = this.draft.trim();
          if (this.attachments.length) {
            const lines = this.attachments.map((file) => '- ' + file.path).join('\n');
            message = (message ? message + '\n\n' : '') + 'Attached files:\n' + lines;
          }
          this.draft = '';
          this.attachments = [];
          this.fitComposer();
          if (this.compressing || this.compressArmed || this.waitPhase === 'compressing') {
            this.messages.push({ id: 'local-' + Date.now(), role: 'user', agent_name: 'human', content: message });
            this.scrollChat(true);
            this.steerText = message;
            return;
          }
          if (this.sending && this.workingSubagents.length) {
            this.messages.push({ id: 'local-' + Date.now(), role: 'user', agent_name: 'human', content: message });
            this.scrollChat(true);
            await this.runChat(message);
            return;
          }
          if (this.sending) {
            this.flushLive();
            this.messages.push({ id: 'local-' + Date.now(), role: 'user', agent_name: 'human', content: message });
            this.scrollChat(true);
            this.steerText = message;
            this.stopRun();
            return;
          }
          this.messages.push({ id: 'local-' + Date.now(), role: 'user', agent_name: 'human', content: message });
          this.scrollChat(true);
          await this.runChat(message);
        },
        async retryMessage(msg) {
          if (this.sending || this.chatLocked || !msg || !msg.failed) return;
          const index = this.messages.findIndex((item) => item.id === msg.id);
          let user = null;
          for (let i = index - 1; i >= 0; i--) {
            if (this.messages[i].role === 'user' && !this.scheduledText(this.messages[i])) {
              user = this.messages[i];
              break;
            }
          }
          if (!user || !String(user.content || '').trim()) return;
          this.streamError = '';
          await this.runChat(String(user.content), {
            retry: Number(user.id) > 0,
            failedId: Number(msg.id) > 0 ? Number(msg.id) : 0
          });
        },
        retryLast() {
          const failed = [...this.messages].reverse().find((msg) => msg.failed);
          if (failed) {
            this.retryMessage(failed);
            return;
          }
          const users = this.messages.filter((msg) => msg.role === 'user' && !this.scheduledText(msg));
          const user = users[users.length - 1];
          if (!user || this.sending || this.chatLocked) return;
          this.streamError = '';
          this.runChat(String(user.content), { retry: Number(user.id) > 0, failedId: 0 });
        },
        async runChat(message, retryOpts) {
          const chatProject = this.projectId || 0;
          const runId = Date.now() + Math.random();
          this.chatRun = runId;
          this.chatStreamProject = chatProject;
          this.awaitingModel = false;
          this.sending = true;
          this.answerStarted = false;
          this.userStop = false;
          this.toolPending = false;
          this.streamEnded = false;
          this.unsavedReply = '';
          this.unsavedDetail = null;
          this.live = '';
          this.liveDetail = { thinking: [], tools: [] };
          this.replyId = null;
          this.liveAgent = 'orchestrator';
          this.streamError = '';
          this.slowReply = false;
          this.waitPhase = '';
          this.armSlowTimer();
          this.scrollChat();
          const generation = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
          this.chatGeneration = generation;
          const controller = new AbortController();
          this.chatAbort = controller;
          let aborted = false;
          try {
            const res = await fetch('/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                project_id: chatProject,
                message: message,
                generation: generation,
                retry: !!(retryOpts && retryOpts.retry),
                failed_id: retryOpts && retryOpts.failedId ? retryOpts.failedId : 0,
                saved: !!(retryOpts && retryOpts.saved),
                pause_heartbeat: !!(retryOpts && retryOpts.pauseHeartbeat)
              }),
              signal: controller.signal
            });
            if (res.status === 401) {
              this.authed = false;
              return;
            }
            if (!res.ok || !res.body) {
              const data = await res.json().catch(function () { return {}; });
              throw new Error(data.error || 'Could not send the message.');
            }
            await this.readSse(res.body);
            if (!this.streamEnded) {
              throw new Error('The connection dropped before the reply finished.');
            }
            const heldError = this.streamError;
            await this.reloadMessages();
            if (!heldError) this.streamError = '';
            await this.refreshStatus();
          } catch (error) {
            const lost = /load failed|failed to fetch|networkerror|connection dropped/i.test(String(error && error.message || ''));
            if (error.name === 'AbortError') {
              aborted = true;
              if ((this.projectId || 0) === chatProject) this.flushLive();
            } else if (lost && (this.projectId || 0) === chatProject) {
              const pinned = this.replyId ? this.messages.find((msg) => msg.id === this.replyId) : null;
              const pinnedText = pinned ? String(pinned.content || '') : '';
              const liveText = String(this.live || '');
              const localText = liveText.length >= pinnedText.length ? liveText : pinnedText;
              const localDetail = pinned && pinned.detail ? pinned.detail : {
                thinking: (this.liveDetail.thinking || []).slice(),
                tools: (this.liveDetail.tools || []).slice()
              };
              this.flushLive();
              await this.keepDroppedReply(localText, localDetail);
            } else if ((this.projectId || 0) === chatProject) {
              const text = error.message || 'The request failed.';
              if (/still loading/i.test(text)) {
                this.streamError = '';
                if (!this.projectOpener || this.projectOpener.projectId !== chatProject) {
                  this.projectOpener = { projectId: chatProject, text: message, saved: !!(retryOpts && retryOpts.saved) };
                }
                await this.refreshModelLoad();
                const load = this.modelLoad;
                this.awaitingModel = !!(load && load.ready !== true && !load.error && load.scratch === false);
              } else {
                this.streamError = text;
                await this.reloadMessages().catch(function () {});
                const last = this.messages[this.messages.length - 1];
                if (!last || !last.failed) {
                  this.messages.push({
                    id: 'fail-' + Date.now(),
                    role: 'assistant',
                    agent_name: 'orchestrator',
                    content: text,
                    failed: 1
                  });
                }
                this.streamError = '';
              }
            }
          } finally {
            if (this.chatRun !== runId) return;
            this.clearSlowTimer();
            this.sending = false;
            this.waitPhase = '';
            this.answerStarted = false;
            this.live = '';
            this.liveDetail = { thinking: [], tools: [] };
            this.replyId = null;
            this.toolPending = false;
            this.chatAbort = null;
            this.compressArmed = false;
            const next = this.steerText;
            this.steerText = '';
            if ((this.projectId || 0) !== chatProject) return;
            if (aborted && !next && this.userStop) {
              this.messages.push({ id: 'stop-' + Date.now(), role: 'assistant', agent_name: 'orchestrator', content: 'Stopped.' });
            }
            if (this.awaitingModel) this.armSlowTimer();
            if (next) await this.runChat(next);
          }
        },
        stopRun() {
          this.actionPrompt = null;
          this.userStop = true;
          const generation = this.chatGeneration || '';
          if (this.chatAbort) this.chatAbort.abort();
          this.api('/api/chat/stop', { method: 'POST', body: { project_id: this.projectId || 0, generation: generation }, quiet: true }).catch(function () {});
        },
        async stopAgents() {
          if (this.stopBusy) return;
          this.stopBusy = true;
          this.stopError = '';
          try {
            await this.api('/api/agents/stop', {
              method: 'POST',
              body: { project_id: this.projectId || 0, generation: this.chatGeneration || '' }
            });
            this.runStopping = true;
            if ((this.projectId || 0) > 0) this.heartbeatPaused = true;
            await this.refreshStatus(true);
            if (this.tab !== 'chat') this.setTab('chat');
            else await this.reloadMessages();
          } catch (error) {
            this.stopError = error.message || 'Could not stop the run.';
          } finally {
            this.stopBusy = false;
          }
        },
        async startAgents() {
          if (this.startBusy || !this.heartbeatPaused) return;
          this.startBusy = true;
          this.stopError = '';
          try {
            await this.api('/api/agents/start', { method: 'POST', body: { project_id: this.projectId || 0 } });
            this.heartbeatPaused = false;
          } catch (error) {
            this.stopError = error.message || 'Could not start the heartbeat.';
          } finally {
            this.startBusy = false;
          }
        },
        answerAction(allow) {
          const prompt = this.actionPrompt;
          if (!prompt) return;
          this.actionPrompt = null;
          this.api('/api/actions/answer', { method: 'POST', body: { id: prompt.id, allow: !!allow }, quiet: true }).catch(function () {});
          this.refreshPendingActions();
        },
        answerPending(item, allow) {
          if (!item || !item.id) return;
          this.pendingActions = this.pendingActions.filter(function (row) { return row.id !== item.id; });
          if (this.actionPrompt && this.actionPrompt.id === item.id) this.actionPrompt = null;
          this.api('/api/actions/answer', { method: 'POST', body: { id: item.id, allow: !!allow }, quiet: true }).catch(function () {});
        },
        async refreshPendingActions() {
          try {
            const data = await this.api('/api/actions/pending', { quiet: true });
            this.pendingActions = data.pending || [];
          } catch (error) {
            this.pendingActions = [];
          }
        },
        openCompliance() {
          this.setTab('compliance');
        },
        fillComplianceForm(status) {
          const s = status || {};
          this.complianceForm = {
            ai_act_applies: s.ai_act_applies || '',
            responsible_person: s.responsible_person || '',
            intended_use: s.intended_use_notes || '',
            compliance_logging: !!s.compliance_logging,
            hitl_external_actions: !!s.hitl_external_actions,
            retention_days: Number(s.retention_days) || 90
          };
          if (s.terms_version) this.termsVersion = s.terms_version;
          this.termsNeeded = !s.terms_accepted;
        },
        async loadCompliance() {
          const data = await this.api('/api/compliance');
          this.complianceIntendedPurpose = data.intended_purpose || '';
          this.complianceDisclosure = data.disclosure || '';
          this.complianceEvents = data.events || [];
          this.fillComplianceForm(data.status || {});
          if (data.status) {
            this.settings = Object.assign({}, this.settings, {
              terms_accepted: !!data.status.terms_accepted,
              terms_accepted_at: data.status.terms_accepted_at || '',
              ai_act_applies: data.status.ai_act_applies || '',
              compliance_logging: data.status.compliance_logging ? '1' : '0',
              hitl_external_actions: data.status.hitl_external_actions ? '1' : '0',
              show_compliance_box: !!data.status.show_compliance_box
            });
          }
        },
        async saveCompliance() {
          this.complianceMessage = '';
          this.complianceError = false;
          try {
            const data = await this.api('/api/compliance', {
              method: 'POST',
              body: {
                ai_act_applies: this.complianceForm.ai_act_applies,
                compliance_responsible_person: this.complianceForm.responsible_person,
                compliance_intended_use: this.complianceForm.intended_use,
                compliance_logging: this.complianceForm.compliance_logging,
                hitl_external_actions: this.complianceForm.hitl_external_actions,
                compliance_retention_days: this.complianceForm.retention_days
              }
            });
            if (data.settings) this.applySettings({ settings: data.settings, hardware: this.hardware });
            this.fillComplianceForm(data.status || {});
            this.complianceDisclosure = data.disclosure || this.complianceDisclosure;
            this.complianceMessage = 'Saved.';
            await this.loadCompliance();
          } catch (error) {
            this.complianceError = true;
            this.complianceMessage = error.message;
          }
        },
        async acceptTerms() {
          try {
            const data = await this.api('/api/compliance/terms', { method: 'POST', body: {} });
            if (data.settings) this.applySettings({ settings: data.settings, hardware: this.hardware });
            this.fillComplianceForm(data.status || {});
            this.termsNeeded = false;
          } catch (error) {
            this.complianceError = true;
            this.complianceMessage = error.message;
          }
        },
        async downloadSystemCard() {
          try {
            const res = await fetch('/api/compliance/system-card?download=1', { cache: 'no-store' });
            if (!res.ok) throw new Error('Could not download the system card.');
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'danaco-system-card.md';
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            if (this.tab === 'compliance') await this.loadCompliance();
          } catch (error) {
            this.complianceError = true;
            this.complianceMessage = error.message;
          }
        },
        async copyDisclosure() {
          const text = this.complianceDisclosure || '';
          try {
            await navigator.clipboard.writeText(text);
            this.disclosureCopied = true;
            setTimeout(() => { this.disclosureCopied = false; }, 2000);
          } catch (error) {
            this.complianceError = true;
            this.complianceMessage = 'Could not copy.';
          }
        },
        errorText(text) {
          const value = String(text || '').trim();
          if (!value) return 'Error: Something went wrong.';
          if (value.startsWith('Error:')) return value;
          if (value.startsWith('Tool error: ')) return 'Error: ' + value.slice('Tool error: '.length);
          return 'Error: ' + value;
        },
        shownContent(msg) {
          let value = String((msg && msg.content) || '');
          if (msg && msg.role === 'assistant') value = stripToolResultLeak(stripChatTags(value));
          if (!msg || !msg.failed) return value;
          if (value.includes('\n\nError: ')) return value;
          return this.errorText(value);
        },
        toggleTrace(key) {
          this.traceOpen = Object.assign({}, this.traceOpen, { [key]: !this.traceOpen[key] });
        },
        noteThinking(data) {
          const agent = data.agent || 'orchestrator';
          const blocks = this.liveDetail.thinking;
          let last = blocks[blocks.length - 1];
          if (last && last.agent === agent) last.text += data.text || '';
          else {
            blocks.push({ agent: agent, text: data.text || '' });
            last = blocks[blocks.length - 1];
          }
          if (last && last.text.length > 6000) {
            last.text = 'Earlier reasoning was set aside.\n\n' + last.text.slice(-2500);
          }
        },
        trimThinking(data) {
          if (data.agent && data.agent !== 'orchestrator') return;
          const cut = data.text || '';
          const blocks = this.liveDetail.thinking;
          const last = blocks[blocks.length - 1];
          if (!last || !cut || !last.text.endsWith(cut)) return;
          last.text = last.text.slice(0, -cut.length);
          if (!last.text) blocks.pop();
        },
        noteTool(data) {
          this.liveDetail.tools.push({
            agent: data.agent || '',
            name: data.name || 'tool',
            args: data.args || {},
            result: ''
          });
        },
        noteToolResult(data) {
          const name = data.name || '';
          const tools = this.liveDetail.tools;
          for (let i = tools.length - 1; i >= 0; i--) {
            if (tools[i].name === name && !tools[i].result) {
              tools[i].result = data.text || '';
              return;
            }
          }
        },
        armSlowTimer() {
          this.clearSlowTimer();
          this.slowTimer = setTimeout(() => {
            if ((this.sending || this.awaitingModel) && !this.live) this.slowReply = true;
          }, 20000);
        },
        clearSlowTimer() {
          if (this.slowTimer) clearTimeout(this.slowTimer);
          this.slowTimer = null;
        },
        async readSse(body) {
          const runId = this.chatRun;
          const reader = body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (this.chatRun !== runId) return;
            buf += decoder.decode(chunk.value, { stream: true });
            const parts = buf.split('\n\n');
            buf = parts.pop() || '';
            parts.forEach((part) => {
              if (this.chatRun === runId) this.applySse(part);
            });
          }
          if (this.chatRun === runId && buf.trim()) this.applySse(buf);
        },
        openAssistant() {
          for (let i = this.messages.length - 1; i >= 0; i--) {
            const msg = this.messages[i];
            if (msg.role === 'user') return null;
            if (msg.role === 'assistant' && !msg.failed) return msg;
          }
          return null;
        },
        applyUnsavedReply(serverText) {
          const local = String(this.unsavedReply || '');
          if (!local.trim()) {
            this.unsavedReply = '';
            this.unsavedDetail = null;
            return;
          }
          const server = String(serverText || '');
          if (server.length >= local.length) {
            this.unsavedReply = '';
            this.unsavedDetail = null;
            return;
          }
          const draft = this.openAssistant();
          const detail = this.unsavedDetail;
          if (draft) {
            if (String(draft.content || '').length < local.length) draft.content = local;
            if (detail && ((detail.thinking && detail.thinking.length) || (detail.tools && detail.tools.length))) draft.detail = detail;
            return;
          }
          if (this.messages.some((msg) => msg.role === 'assistant' && String(msg.content || '') === local)) return;
          this.messages.push({
            id: 'live-' + Date.now(),
            role: 'assistant',
            agent_name: 'orchestrator',
            content: local,
            detail: detail || { thinking: [], tools: [] }
          });
        },
        async keepDroppedReply(localText, localDetail) {
          const local = String(localText || '');
          if (local.trim()) {
            this.unsavedReply = local;
            this.unsavedDetail = localDetail || null;
          }
          try {
            await this.reloadMessages();
          } catch (error) {
            this.applyUnsavedReply('');
          }
          let last = null;
          for (let i = this.messages.length - 1; i >= 0; i--) {
            const msg = this.messages[i];
            if (msg.role === 'user') break;
            if (msg.role === 'assistant') {
              last = msg;
              break;
            }
          }
          const body = String((last && last.content) || '').trim();
          if (body && !/^the connection dropped before the reply finished\.?$/i.test(body)) return;
          if (last && last.failed && /connection dropped/i.test(body)) return;
          this.messages.push({
            id: 'fail-' + Date.now(),
            role: 'assistant',
            agent_name: 'orchestrator',
            content: 'The connection dropped before the reply finished.',
            failed: 1
          });
        },
        holdReply(allowClear) {
          const live = this.live || '';
          const thinking = this.liveDetail.thinking || [];
          const tools = this.liveDetail.tools || [];
          if (!live && !thinking.length && !tools.length) {
            if (!allowClear) return;
            const existing = this.replyId ? this.messages.find((msg) => msg.id === this.replyId) : null;
            if (existing) {
              existing.content = '';
              existing.detail = { thinking: [], tools: [] };
            }
            return;
          }
          const detail = {
            thinking: thinking.map((block) => ({ agent: block.agent, text: block.text })),
            tools: tools.map((tool) => ({ agent: tool.agent, name: tool.name, args: tool.args, result: tool.result }))
          };
          let row = this.replyId ? this.messages.find((msg) => msg.id === this.replyId) : null;
          if (!row) {
            row = {
              id: 'streaming-' + this.chatRun,
              role: 'assistant',
              agent_name: this.liveAgent || 'orchestrator',
              content: live,
              detail: detail
            };
            this.messages.push(row);
            this.replyId = row.id;
            return;
          }
          row.agent_name = this.liveAgent || row.agent_name;
          row.content = live;
          row.detail = detail;
          this.replyId = row.id;
        },
        flushLive() {
          this.holdReply();
          const row = this.replyId ? this.messages.find((msg) => msg.id === this.replyId) : null;
          if (row && !(Number(row.id) > 0)) row.id = 'live-' + Date.now() + Math.random();
          this.replyId = null;
          this.live = '';
          this.liveDetail = { thinking: [], tools: [] };
        },
        applySse(raw) {
          if (!raw || raw.charAt(0) === ':') return;
          if (this.chatStreamProject !== (this.projectId || 0)) return;
          let event = 'message';
          const dataLines = [];
          raw.split('\n').forEach((line) => {
            if (line.indexOf('event:') === 0) event = line.slice(6).trim();
            if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim());
          });
          if (!dataLines.length) return;
          let data = {};
          try { data = JSON.parse(dataLines.join('\n')); } catch (error) { return; }
          if (event === 'phase') {
            this.waitPhase = data.phase || '';
            if (data.settled) this.compressArmed = false;
          } else if (event === 'token') {
            this.slowReply = false;
            this.waitPhase = '';
            this.clearSlowTimer();
            if (this.live && this.liveAgent !== data.agent) this.flushLive();
            this.liveAgent = data.agent || this.liveAgent;
            this.live = stripToolResultLeak(stripChatTags(this.live + (data.text || '')));
            if (data.text) this.answerStarted = true;
            this.holdReply();
            this.scrollChat();
          } else if (event === 'trim') {
            const cut = data.text || '';
            if ((!data.agent || data.agent === 'orchestrator') && cut && this.live.endsWith(cut)) {
              this.live = this.live.slice(0, -cut.length);
            }
            this.holdReply(true);
            this.scrollChat();
          } else if (event === 'thinking') {
            this.slowReply = false;
            this.waitPhase = '';
            this.answerStarted = false;
            this.noteThinking(data);
            this.holdReply();
            this.scrollChat();
          } else if (event === 'thinking_trim') {
            this.trimThinking(data);
            this.holdReply();
            this.scrollChat();
          } else if (event === 'context') {
            this.context = { used: Number(data.used) || 0, total: Number(data.total) || 0 };
          } else if (event === 'notice') {
            this.holdReply();
            const text = data.text || '';
            const last = this.messages[this.messages.length - 1];
            if (text && (!last || last.role !== 'notice' || last.content !== text)) {
              this.messages.push({ id: 'notice-' + Date.now(), role: 'notice', content: text });
              this.scrollChat();
            }
            if (text === 'Older messages have been compressed') {
              this.compressArmed = false;
              if (this.steerText && this.chatAbort && !this.userStop) this.chatAbort.abort();
            }
          } else if (event === 'delegation') {
            this.toolPending = false;
            this.delegation = {
              agent: data.agent,
              project: data.project || '',
              at: Date.now(),
              seen: false
            };
          } else if (event === 'install_prompt' || event === 'action_prompt') {
            this.actionPrompt = {
              id: data.id,
              kind: data.kind || (event === 'install_prompt' ? 'install' : 'action'),
              summary: data.summary || (data.command ? ('Allow this install? ' + data.command) : 'Allow this action?'),
              command: data.command || ''
            };
            this.refreshPendingActions();
            this.scrollChat();
          } else if (event === 'tool_call') {
            this.waitPhase = '';
            this.noteTool(data);
            this.holdReply();
            this.scrollChat();
          } else if (event === 'tool_result') {
            this.noteToolResult(data);
            this.holdReply();
            this.scrollChat();
          } else if (event === 'activity') {
            this.waitPhase = '';
            this.toolPending = true;
            this.scrollChat();
          } else if (event === 'stopped') {
            this.streamEnded = true;
            this.streamError = '';
          } else if (event === 'done') {
            this.streamEnded = true;
          } else if (event === 'error') {
            this.streamEnded = true;
            this.streamError = data.text || 'The model failed.';
          } else if (event === 'cpu') {
            if (!this.settings) this.settings = {};
            this.settings.cpu_fallback = data.cpu ? '1' : '0';
          } else if (event === 'status' && data.agent) {
            const found = this.agents.find((agent) => agent.name === data.agent);
            if (found) {
              found.status = data.status;
              found.label = ({
                idle: 'Idle',
                thinking: 'Thinking',
                executing_tool: 'Executing Tool',
                completed: 'Completed',
                error: 'Error',
                stuck: 'Stuck'
              })[data.status] || data.status;
            }
            if (data.agent !== 'scheduler' && data.status === 'thinking') {
              this.answerStarted = false;
              this.toolPending = false;
            }
            if (data.status === 'executing_tool') this.toolPending = false;
            if (this.delegation && this.delegation.agent === data.agent) {
              if (data.status === 'thinking' || data.status === 'executing_tool') this.delegation.seen = true;
              else this.delegation = null;
            }
          }
        },
        taskStatus(task) {
          if (task.status === 'archived') return 'archived';
          if (task.status === 'done' || task.status === 'review') return 'done';
          return 'in_progress';
        },
        subtaskStatus(sub) {
          return sub && sub.status === 'done' ? 'done' : 'in_progress';
        },
        currentStep(task) {
          const steps = task && Array.isArray(task.subtasks) ? task.subtasks : [];
          return steps.find((sub) => this.subtaskStatus(sub) !== 'done' && String(sub.title || '').trim() !== '') || null;
        },
        currentHumanStep(task) {
          const current = this.currentStep(task);
          if (!current) return null;
          return String(current.assigned_agent || task.assigned_agent || '').toLowerCase() === 'human' ? current : null;
        },
        isCurrentHumanStep(task, sub) {
          const current = this.currentHumanStep(task);
          return !!(current && sub && current.id === sub.id);
        },
        stepWithNote(description, note) {
          const prior = String(description || '').trim();
          if (!note) return prior;
          if (prior === note || prior.endsWith('\n\n' + note)) return prior;
          const joined = prior ? prior + '\n\n' + note : note;
          return joined.length > 20000 ? joined.slice(0, 20000) : joined;
        },
        nextOpenStep(task, afterId) {
          const steps = task && Array.isArray(task.subtasks) ? task.subtasks : [];
          const index = steps.findIndex((item) => item.id === afterId);
          for (let i = index + 1; i < steps.length; i++) {
            if (this.subtaskStatus(steps[i]) !== 'done' && String(steps[i].title || '').trim() !== '') return steps[i];
          }
          return null;
        },
        stepKind(title) {
          const text = String(title || '').toLowerCase();
          if (/\b(report|cross off)\b/.test(text)) return 'report';
          if (/\bpdf\b/.test(text) && /\b(read|check)\b/.test(text)) return 'check';
          if (/\bpdf\b/.test(text)) return 'pdf';
          if (/\b(write|save|markdown|draft)\b/.test(text)) return 'write';
          return '';
        },
        stepResult(task, sub) {
          if (this.subtaskStatus(sub) !== 'done') return '';
          const own = String(sub && sub.result || '').trim();
          if (own) return this.visibleStepResult(sub, own);
          const shared = String(task && task.result || '').trim();
          if (!shared) return '';
          const steps = (task.subtasks || []).filter((item) => this.subtaskStatus(item) === 'done' && !String(item.result || '').trim());
          let owners = [];
          if (/\.pdf\b/i.test(shared)) owners = steps.filter((item) => this.stepKind(item.title) === 'pdf');
          else if (/\.md\b/i.test(shared)) owners = steps.filter((item) => this.stepKind(item.title) === 'write');
          if (!owners.length) owners = steps.filter((item) => this.stepKind(item.title) === 'report');
          if (!owners.length && steps.length) owners = [steps[steps.length - 1]];
          const pick = owners[owners.length - 1];
          return pick && pick.id === sub.id ? this.visibleStepResult(sub, shared) : '';
        },
        visibleStepResult(sub, line) {
          const hidden = this.hiddenStepResults[sub.id];
          if (hidden && line === hidden) return '';
          if (hidden) delete this.hiddenStepResults[sub.id];
          return line;
        },
        stepFileHref(path) {
          const project = (this.projects || []).find((item) => item.id === this.projectId);
          const folder = project && project.folder_name ? project.folder_name : '';
          const rel = String(path || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
          if (!folder || !rel || rel.indexOf('..') !== -1) return '';
          return '/preview/project/' + encodeURIComponent(folder) + '/' + rel;
        },
        resultParts(text) {
          const src = String(text || '');
          const re = /((?:[\p{L}0-9][\p{L}0-9._-]*\/)*[\p{L}0-9][\p{L}0-9._-]*\.(?:pdf|md|markdown|txt|html?|svg|png|jpe?g|gif|webp))/giu;
          const parts = [];
          let last = 0;
          let match;
          while ((match = re.exec(src))) {
            const path = match[1];
            if (path.indexOf('..') !== -1) continue;
            if (match.index > last) parts.push({ text: src.slice(last, match.index) });
            const href = this.stepFileHref(path);
            parts.push(href ? { text: path, href: href } : { text: path });
            last = match.index + path.length;
          }
          if (last < src.length) parts.push({ text: src.slice(last) });
          if (!parts.length) parts.push({ text: src });
          return parts;
        },
        stepsDone(task) {
          const steps = task && Array.isArray(task.subtasks) ? task.subtasks : [];
          return steps.length > 0 && steps.every((sub) => this.subtaskStatus(sub) === 'done');
        },
        openTasks() {
          return this.tasks.filter((task) => {
            const status = this.taskStatus(task);
            return (status === 'in_progress' || status === 'done') && task.project_id === this.projectId;
          }).sort((a, b) => (Number(a.position) - Number(b.position)) || (a.id - b.id));
        },
        taskFailed(task) {
          return Number(task && task.failed) === 1;
        },
        taskState(task) {
          if (this.taskStatus(task) === 'done' || this.stepsDone(task)) return 'finished';
          const steps = task && Array.isArray(task.subtasks) ? task.subtasks : [];
          if (steps.some((sub) => this.subtaskStatus(sub) === 'done')) return 'active';
          return 'todo';
        },
        taskNextRun(task) {
          if (Number(task.held) === 1 && !String(task.schedule_time || '').trim()) return '';
          const when = String(task.schedule_time || '').trim();
          let at = when ? Date.parse(when.replace(' ', 'T')) : NaN;
          if (Number.isNaN(at) || at <= Date.now()) {
            return '';
          }
          if (Number.isNaN(at)) return '';
          if (at <= Date.now()) return 'Now';
          const date = new Date(at);
          const now = new Date();
          const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
          const day = Math.round((dayStart - start) / 86400000);
          const clock = date.getHours() + ':' + String(date.getMinutes()).padStart(2, '0');
          const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          if (day < 0) {
            if (day > -7) return weekdays[date.getDay()] + ' ' + clock;
            return months[date.getMonth()] + ' ' + date.getDate() + ' ' + clock;
          }
          if (day === 0) return 'Today ' + clock;
          if (day === 1) return 'Tomorrow ' + clock;
          if (day < 7) return weekdays[date.getDay()] + ' ' + clock;
          return months[date.getMonth()] + ' ' + date.getDate() + ' ' + clock;
        },
        taskStatusIndex() {
          const order = ['todo', 'active', 'finished'];
          const index = order.indexOf(this.taskFilter.state);
          return index < 0 ? 0 : index;
        },
        taskMatchesFilter(task) {
          return this.taskState(task) === this.taskFilter.state;
        },
        shownTasks() {
          return this.openTasks().filter((task) => this.taskMatchesFilter(task));
        },
        moveOpenTask(fromId, toId, after) {
          if (!fromId || fromId === toId) return;
          const visible = this.shownTasks();
          const from = visible.findIndex((task) => task.id === fromId);
          const to = visible.findIndex((task) => task.id === toId);
          if (from < 0 || to < 0) return;
          let dest = after ? to + 1 : to;
          if (from < dest) dest -= 1;
          if (dest === from) return;
          const next = visible.slice();
          const moved = next.splice(from, 1)[0];
          next.splice(dest, 0, moved);
          const visibleIds = {};
          next.forEach((task) => { visibleIds[task.id] = true; });
          let cursor = 0;
          const merged = [];
          this.openTasks().forEach((task) => {
            if (visibleIds[task.id]) merged.push(next[cursor++]);
            else merged.push(task);
          });
          merged.forEach((task, index) => { task.position = index; });
        },
        taskDragStyle(task) {
          if (this.dragTaskId !== task.id || !this.dragCard) return null;
          const card = this.dragCard;
          return {
            left: card.x + 'px',
            top: card.y + 'px',
            width: card.width + 'px',
            height: card.height + 'px'
          };
        },
        onTaskPointerDown(task, event) {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          const card = event.currentTarget.closest('[data-task-id]');
          if (!card) return;
          const rect = card.getBoundingClientRect();
          this.dragTaskId = task.id;
          this.dragTaskOrder = this.openTasks().map((item) => item.id).join(',');
          this.dragCard = {
            width: rect.width,
            height: rect.height,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            x: rect.left,
            y: rect.top
          };
          if (!this._taskDragMove) {
            this._taskDragMove = (ev) => this.onTaskPointerMove(ev);
            this._taskDragStop = () => this.onTaskPointerUp();
          }
          window.addEventListener('pointermove', this._taskDragMove);
          window.addEventListener('pointerup', this._taskDragStop);
          window.addEventListener('pointercancel', this._taskDragStop);
          document.documentElement.classList.add('is-task-drag');
          event.preventDefault();
        },
        onTaskPointerMove(event) {
          if (!this.dragTaskId || !this.dragCard) return;
          this.dragCard.x = event.clientX - this.dragCard.offsetX;
          this.dragCard.y = event.clientY - this.dragCard.offsetY;
          const el = document.elementFromPoint(event.clientX, event.clientY);
          const card = el && el.closest('[data-task-id]');
          if (!card) return;
          const overId = Number(card.getAttribute('data-task-id'));
          if (!overId || overId === this.dragTaskId) return;
          const rect = card.getBoundingClientRect();
          this.moveOpenTask(this.dragTaskId, overId, event.clientY > rect.top + rect.height / 2);
        },
        async onTaskPointerUp() {
          window.removeEventListener('pointermove', this._taskDragMove);
          window.removeEventListener('pointerup', this._taskDragStop);
          window.removeEventListener('pointercancel', this._taskDragStop);
          document.documentElement.classList.remove('is-task-drag');
          if (!this.dragTaskId) return;
          const order = this.openTasks().map((item) => item.id);
          const changed = order.join(',') !== this.dragTaskOrder;
          this.dragTaskId = null;
          this.dragTaskOrder = '';
          this.dragCard = null;
          if (!changed || !this.projectId) return;
          try {
            await this.api('/api/tasks/reorder', { method: 'POST', body: { project_id: this.projectId, ids: order } });
          } catch (error) {
            await this.reloadTasks();
          }
        },
        stepKey(sub) {
          if (sub && sub.id) return 's' + sub.id;
          return 'n' + String(sub && sub.key != null ? sub.key : '');
        },
        stepList(listName) {
          if (listName === 'new') return this.newSteps;
          const task = this.tasks.find((item) => String(item.id) === String(listName));
          return task && Array.isArray(task.subtasks) ? task.subtasks : null;
        },
        stepDragStyle(sub) {
          if (this.dragStepKey !== this.stepKey(sub) || !this.dragStepCard) return null;
          const card = this.dragStepCard;
          return {
            left: card.x + 'px',
            top: card.y + 'px',
            width: card.width + 'px',
            height: card.height + 'px'
          };
        },
        moveStepList(list, fromKey, toKey, after) {
          if (!fromKey || fromKey === toKey || !Array.isArray(list)) return;
          const from = list.findIndex((item) => this.stepKey(item) === fromKey);
          const to = list.findIndex((item) => this.stepKey(item) === toKey);
          if (from < 0 || to < 0) return;
          let dest = after ? to + 1 : to;
          if (from < dest) dest -= 1;
          if (dest === from) return;
          const moved = list.splice(from, 1)[0];
          list.splice(dest, 0, moved);
          list.forEach((item, index) => { item.position = index; });
        },
        onStepPointerDown(listName, event) {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          const row = event.currentTarget.closest('[data-step-key]');
          if (!row) return;
          listName = String(listName);
          const list = this.stepList(listName);
          if (!list || list.length < 2) return;
          const rect = row.getBoundingClientRect();
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          this.dragStepKey = row.getAttribute('data-step-key') || '';
          this.dragStepList = listName;
          this.dragStepOrder = list.map((item) => this.stepKey(item)).join(',');
          this.dragStepCard = {
            width: rect.width,
            height: rect.height,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            x: rect.left,
            y: rect.top
          };
          if (!this._stepDragMove) {
            this._stepDragMove = (ev) => this.onStepPointerMove(ev);
            this._stepDragStop = () => this.onStepPointerUp();
          }
          window.addEventListener('pointermove', this._stepDragMove);
          window.addEventListener('pointerup', this._stepDragStop);
          window.addEventListener('pointercancel', this._stepDragStop);
          document.documentElement.classList.add('is-step-drag');
          event.preventDefault();
        },
        onStepPointerMove(event) {
          if (!this.dragStepKey || !this.dragStepCard) return;
          this.dragStepCard.x = event.clientX - this.dragStepCard.offsetX;
          this.dragStepCard.y = event.clientY - this.dragStepCard.offsetY;
          const el = document.elementFromPoint(event.clientX, event.clientY);
          const row = el && el.closest('[data-step-key]');
          if (!row) return;
          const listEl = row.closest('[data-step-list]');
          if (!listEl || listEl.getAttribute('data-step-list') !== this.dragStepList) return;
          const overKey = row.getAttribute('data-step-key') || '';
          if (!overKey || overKey === this.dragStepKey) return;
          const rect = row.getBoundingClientRect();
          this.moveStepList(this.stepList(this.dragStepList), this.dragStepKey, overKey, event.clientY > rect.top + rect.height / 2);
        },
        async onStepPointerUp() {
          window.removeEventListener('pointermove', this._stepDragMove);
          window.removeEventListener('pointerup', this._stepDragStop);
          window.removeEventListener('pointercancel', this._stepDragStop);
          document.documentElement.classList.remove('is-step-drag');
          const listName = this.dragStepList;
          const previous = this.dragStepOrder;
          const list = this.stepList(listName) || [];
          const order = list.map((item) => this.stepKey(item));
          const changed = order.join(',') !== previous;
          const taskId = listName === 'new' ? 0 : Number(listName);
          const save = changed && taskId > 0;
          if (save) this.stepOrderSaving = true;
          this.dragStepKey = '';
          this.dragStepList = '';
          this.dragStepOrder = '';
          this.dragStepCard = null;
          if (!save) return;
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          const generation = this.taskReloadGen;
          try {
            const saved = await this.api('/api/tasks/' + taskId + '/subtasks/reorder', { method: 'POST', body: { ids: list.map((item) => item.id) } });
            if (generation !== this.taskReloadGen) return;
            this.replaceTask(saved.task);
          } catch (error) {
            this.stepOrderSaving = false;
            if (generation === this.taskReloadGen) await this.reloadTasks();
          } finally {
            this.stepOrderSaving = false;
          }
        },
        archivedTasks() {
          return this.tasks.filter((task) => task.status === 'archived' && task.project_id === this.projectId)
            .sort((a, b) => String(b.finished_at || b.created_at || '').localeCompare(String(a.finished_at || a.created_at || '')) || (b.id - a.id));
        },
        archivedVisible() {
          const all = this.archivedTasks();
          return this.finishedOpen ? all : all.slice(0, 4);
        },
        toggleArchive(task) {
          this.openArchive = this.openArchive === task.id ? null : task.id;
        },
        taskFieldFocused() {
          const el = document.activeElement;
          return !!(el && el.closest && el.closest('.tasks-view input, .tasks-view textarea'));
        },
        researchFieldFocused() {
          const el = document.activeElement;
          return !!(el && el.closest && el.closest('.research-view input, .research-view textarea'));
        },
        async reloadTasks() {
          if (this.taskLoading || this.taskFieldFocused() || this.dragStepKey || this.stepOrderSaving) return;
          const generation = (this.taskReloadGen || 0) + 1;
          this.taskReloadGen = generation;
          this.taskLoading = true;
          try {
            const data = await this.api('/api/tasks');
            if (generation !== this.taskReloadGen || this.taskFieldFocused() || this.dragStepKey || this.stepOrderSaving) return;
            if (Array.isArray(data.tasks)) {
              this.tasks = data.tasks;
              data.tasks.forEach((task) => {
                if (this.expandedTasks[task.id] === undefined && this.currentHumanStep(task)) this.expandedTasks[task.id] = true;
              });
            }
          } catch (error) {
          } finally {
            this.taskLoading = false;
          }
        },
        startAddTask() {
          this.openTask = null;
          this.addingTask = true;
          this.taskError = '';
          this.taskEdit = { title: '', when: 'never', schedule_time: '' };
          this.newSteps = [];
          this.newStepTitle = '';
          this.newStepDetail = '';
          this.newStepAgent = 'orchestrator';
          this.$nextTick(() => {
            if (this.$refs.taskTitle) this.$refs.taskTitle.focus();
          });
        },
        cancelAddTask() {
          this.addingTask = false;
          this.taskDraft = '';
          this.taskError = '';
          this.taskEdit = {};
          this.newSteps = [];
          this.newStepTitle = '';
          this.newStepDetail = '';
        },
        stageNewStep() {
          const title = String(this.newStepTitle || '').trim();
          if (!title) return;
          this._newStepSeq = (this._newStepSeq || 0) + 1;
          this.newSteps.push({
            key: this._newStepSeq,
            title: title,
            description: String(this.newStepDetail || '').trim(),
            assigned_agent: this.newStepAgent || 'orchestrator'
          });
          this.newStepTitle = '';
          this.newStepDetail = '';
        },
        removeNewStep(index) {
          this.newSteps.splice(index, 1);
        },
        flatTitle(text) {
          const line = String(text || '').replace(/\s+/g, ' ').trim();
          if (line.length <= 125) return line;
          return line.slice(0, 122).trimEnd() + '...';
        },
        async addTask() {
          this.taskError = '';
          const title = this.flatTitle(this.taskEdit.title);
          if (!title) {
            this.taskError = 'Task title is required.';
            return;
          }
          const never = this.taskEdit.when === 'never';
          const scheduled = this.taskEdit.when === 'at';
          const stamp = scheduled ? this.taskScheduleStamp(this.taskEdit.schedule_time) : '';
          if (scheduled && !stamp) {
            this.taskError = 'Choose a time.';
            return;
          }
          let projectId = this.projectId;
          if (!projectId) {
            this.taskError = this.projects.length ? 'Choose a project for this task.' : 'Create a project first.';
            return;
          }
          const body = {
            project_id: projectId,
            title: title,
            status: 'in_progress',
            schedule_time: never ? 'never' : (stamp || null)
          };
          if (this.newSteps.length) {
            body.steps = this.newSteps.map((step) => ({
              title: step.title,
              description: step.description || '',
              assigned_agent: step.assigned_agent || 'orchestrator'
            }));
          }
          try {
            await this.api('/api/tasks', { method: 'POST', body: body });
            this.cancelAddTask();
            this.taskFilter.state = 'todo';
            await this.reloadTasks();
          } catch (error) {
            this.taskError = error.message || 'Could not add the task.';
          }
        },
        toggleSteps(task) {
          this.expandedTasks[task.id] = !this.expandedTasks[task.id];
        },
        toggleTask(task) {
          if (this.openTask === task.id) {
            this.openTask = null;
            return;
          }
          if (this.addingTask) this.cancelAddTask();
          this.openTask = task.id;
          this.expandedTasks[task.id] = true;
          this.taskError = '';
          if (!this.subtaskAgents[task.id]) this.subtaskAgents[task.id] = task.assigned_agent || 'orchestrator';
          const stamp = String(task.schedule_time || '').replace(' ', 'T').slice(0, 16);
          const heldOff = Number(task.held) === 1 && !stamp;
          this.taskEdit = {
            title: this.flatTitle(task.title),
            when: heldOff ? 'never' : 'at',
            schedule_time: stamp || (heldOff ? '' : this.taskSoonStamp())
          };
        },
        onTaskWhen() {
          if (this.taskEdit.when === 'at' && !this.taskEdit.schedule_time) {
            this.taskEdit.schedule_time = this.taskSoonStamp();
          }
        },
        taskSoonStamp() {
          const when = new Date(Date.now() + 2 * 60 * 1000);
          const pad = (n) => String(n).padStart(2, '0');
          return when.getFullYear() + '-' + pad(when.getMonth() + 1) + '-' + pad(when.getDate()) + 'T' + pad(when.getHours()) + ':' + pad(when.getMinutes());
        },
        taskScheduleStamp(value) {
          let text = String(value || '').trim().replace('T', ' ').replace(/\.\d+$/, '');
          if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) text += ':00';
          return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? text : '';
        },
        taskWhen(task) {
          if (Number(task.held) === 1 && !task.schedule_time) return 'never';
          return task.schedule_time || 'immediately';
        },
        async saveTask(task) {
          this.taskError = '';
          const never = this.taskEdit.when === 'never';
          const scheduled = this.taskEdit.when === 'at';
          const stamp = scheduled ? this.taskScheduleStamp(this.taskEdit.schedule_time) : '';
          if (scheduled && !stamp) {
            this.taskError = 'Choose a time.';
            return;
          }
          const body = {
            title: this.flatTitle(this.taskEdit.title),
            schedule_time: never ? 'never' : (stamp || null)
          };
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          try {
            const saved = await this.api('/api/tasks/' + task.id, { method: 'PATCH', body: body });
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            Object.assign(task, saved.task);
            if (this.taskStatus(saved.task) !== 'done') this.openTask = null;
          } catch (error) {
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.taskError = error.message || 'Could not save the task.';
          }
        },
        async setTaskStatus(task, status) {
          const saved = await this.api('/api/tasks/' + task.id, { method: 'PATCH', body: { status: status } });
          Object.assign(task, saved.task);
        },
        async archiveTask(task) {
          const saved = await this.api('/api/tasks/' + task.id, { method: 'PATCH', body: { status: 'archived' } });
          Object.assign(task, saved.task);
          if (this.openTask === task.id) this.openTask = null;
        },
        async restoreTask(task) {
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          try {
            const saved = await this.api('/api/tasks/' + task.id, { method: 'PATCH', body: { status: 'in_progress' } });
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            Object.assign(task, saved.task);
            if (this.openArchive === task.id) this.openArchive = null;
          } catch (error) {
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          }
        },
        replaceTask(saved) {
          if (!saved || !saved.id) return;
          const index = this.tasks.findIndex((item) => item.id === saved.id);
          if (index >= 0) this.tasks.splice(index, 1, saved);
        },
        async addSubtask(task) {
          const title = String(this.subtaskDrafts[task.id] || '').trim();
          if (!title) return;
          const description = String(this.subtaskDetails[task.id] || '').trim();
          const agent = this.subtaskAgents[task.id] || task.assigned_agent || 'orchestrator';
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          try {
            const saved = await this.api('/api/tasks/' + task.id + '/subtasks', { method: 'POST', body: { title: title, description: description, assigned_agent: agent } });
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.expandedTasks[task.id] = true;
            this.replaceTask(saved.task);
            this.subtaskDrafts[task.id] = '';
            this.subtaskDetails[task.id] = '';
          } catch (error) {
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.taskError = error.message || 'Could not add the step.';
          }
        },
        async setSubtaskStatus(task, sub, status) {
          const saved = await this.api('/api/subtasks/' + sub.id, { method: 'PATCH', body: { status: status } });
          this.replaceTask(saved.task);
        },
        toggleSubtaskStatus(task, sub) {
          if (this.subtaskStatus(sub) !== 'done' && this.isCurrentHumanStep(task, sub)) {
            this.finishHumanStep(task, sub);
            return;
          }
          const done = this.subtaskStatus(sub) === 'done';
          if (done) {
            const shown = String(sub.result || task.result || '').trim();
            if (shown) this.hiddenStepResults[sub.id] = shown;
          }
          this.setSubtaskStatus(task, sub, done ? 'in_progress' : 'done');
        },
        async rejectReviewTask(task) {
          this.humanStepError = '';
          this.humanStepErrorId = 0;
          try {
            const saved = await this.api('/api/tasks/' + task.id + '/reject', { method: 'POST', body: {} });
            this.replaceTask(saved.task);
            await this.loadWorkflows(true);
          } catch (error) {
            this.humanStepError = error.message || 'Could not reject the review.';
          }
        },
        async finishHumanStep(task, sub) {
          const note = String(this.humanNotes[sub.id] || '').trim();
          const body = { status: 'done' };
          if (note) body.result = note.length > 2000 ? note.slice(0, 2000) : note;
          this.humanStepError = '';
          this.humanStepErrorId = 0;
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          try {
            let saved = await this.api('/api/subtasks/' + sub.id, { method: 'PATCH', body: body });
            const next = this.nextOpenStep(saved.task, sub.id);
            if (note && next) {
              saved = await this.api('/api/subtasks/' + next.id, { method: 'PATCH', body: { description: this.stepWithNote(next.description, note) } });
            }
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.replaceTask(saved.task);
            this.expandedTasks[task.id] = true;
            delete this.humanNotes[sub.id];
            if (saved.task && saved.task.workflow_run_id) await this.loadWorkflows(true);
          } catch (error) {
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.humanStepError = error.message || 'Could not finish the step.';
            this.humanStepErrorId = sub.id;
          }
        },
        async saveSubtask(task, sub) {
          this.subtaskError = '';
          const title = String(this.subtaskEdit.title || '').trim();
          const description = String(this.subtaskEdit.description || '').trim();
          const agent = this.subtaskEdit.assigned_agent || task.assigned_agent || 'orchestrator';
          if (!title) {
            this.subtaskError = 'Step title is required.';
            return;
          }
          this.taskReloadGen = (this.taskReloadGen || 0) + 1;
          try {
            const saved = await this.api('/api/subtasks/' + sub.id, { method: 'PATCH', body: { title: title, description: description, assigned_agent: agent } });
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.replaceTask(saved.task);
            if (this.openSubtask === sub.id) this.openSubtask = null;
          } catch (error) {
            this.taskReloadGen = (this.taskReloadGen || 0) + 1;
            this.subtaskError = error.message || 'Could not save the step.';
          }
        },
        toggleSubtask(task, sub) {
          if (this.openSubtask === sub.id) {
            this.openSubtask = null;
            this.subtaskError = '';
            return;
          }
          this.openSubtask = sub.id;
          this.subtaskError = '';
          this.subtaskEdit = {
            title: sub.title || '',
            description: sub.description || '',
            assigned_agent: sub.assigned_agent || task.assigned_agent || 'orchestrator'
          };
        },
        async deleteSubtask(task, sub) {
          const saved = await this.api('/api/subtasks/' + sub.id + '/delete', { method: 'POST', body: {} });
          this.replaceTask(saved.task);
          if (this.openSubtask === sub.id) this.openSubtask = null;
        },
        async deleteTask(task) {
          if (!window.confirm('Delete ' + task.title + '?')) return;
          await this.api('/api/tasks/' + task.id + '/delete', { method: 'POST', body: {} });
          this.tasks = this.tasks.filter((item) => item.id !== task.id);
          if (this.openTask === task.id) this.openTask = null;
        },
        async clearArchivedTasks() {
          const archived = this.archivedTasks();
          if (!archived.length || !window.confirm('Delete all archived tasks?')) return;
          await this.api('/api/tasks/finished/clear', { method: 'POST', body: { project_id: this.projectId } });
          const ids = {};
          archived.forEach((task) => { ids[task.id] = true; });
          this.tasks = this.tasks.filter((item) => !ids[item.id]);
          if (ids[this.openTask]) this.openTask = null;
        },
        collectOpen(nodes, into) {
          (nodes || []).forEach((node) => {
            if (!node) return;
            if (node.open) into[this.fileIdentity(node)] = true;
            if (node.children) this.collectOpen(node.children, into);
          });
        },
        prepareTree(nodes, openMain, open) {
          return (nodes || []).map((node) => {
            const children = node.children ? this.prepareTree(node.children, false, open) : [];
            const id = (node.scope || '') + '\n' + (node.folder || '') + '\n' + (node.path || '');
            let isOpen = !!(openMain && node.scope === 'wiki' && node.name === 'Main');
            if (open && Object.prototype.hasOwnProperty.call(open, id)) isOpen = true;
            return { ...node, open: isOpen, children: children };
          });
        },
        fileIdentity(node) {
          return (node.scope || '') + '\n' + (node.folder || '') + '\n' + (node.path || '');
        },
        markTreeOpen(node) {
          const id = this.fileIdentity(node);
          const walk = (nodes) => {
            (nodes || []).forEach((item) => {
              if (this.fileIdentity(item) === id) item.open = true;
              if (item.children) walk(item.children);
            });
          };
          walk(this.tree);
        },
        async loadTree() {
          const generation = (this.treeLoad || 0) + 1;
          this.treeLoad = generation;
          const open = {};
          this.collectOpen(this.tree, open);
          const data = await this.api('/api/workspace/tree');
          if (generation !== this.treeLoad) return;
          this.tree = this.prepareTree(data.tree, !Object.keys(open).length, open);
        },
        clearFilePreview() {
          this.filePreviewUrl = '';
        },
        sitePreviewUrl(node) {
          const scope = node && node.scope === 'wiki' ? 'wiki' : 'project';
          const rel = String((node && node.path) || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
          if (!rel) return '';
          if (scope === 'wiki') return '/preview/wiki/' + rel;
          const folder = String((node && node.folder) || '');
          if (!folder) return '';
          return '/preview/project/' + encodeURIComponent(folder) + '/' + rel;
        },
        async openFile(node) {
          if (!node) return;
          const generation = (this.fileLoad || 0) + 1;
          this.fileLoad = generation;
          const name = node.name || '';
          if (node.type === 'dir') {
            this.clearFilePreview();
            this.filePath = '';
            this.fileName = name;
            this.fileScope = node.scope || 'project';
            this.fileFolder = node.folder || '';
            this.fileRel = node.path || '';
            this.fileIsDir = true;
            this.fileContent = '';
            this.fileDraft = '';
            this.fileEditing = false;
            this.structuredData = null;
            this.structuredTableName = '';
            this.fileError = '';
            this.fileMarkdown = false;
            this.fileKey = this.fileIdentity(node);
            this.showingSearch = false;
            return;
          }
          const kind = fileKindOf(name || node.path || '');
          let previewBlocked = false;
          if (kind === 'html' || kind === 'js') {
            const preview = this.sitePreviewUrl(node);
            if (preview) {
              const opened = window.open(preview, '_blank');
              if (opened) opened.opener = null;
              else previewBlocked = true;
            }
          }
          this.clearFilePreview();
          this.filePath = '';
          this.fileName = name;
          this.fileScope = node.scope || 'project';
          this.fileFolder = node.folder || '';
          this.fileRel = node.path || '';
          this.fileIsDir = false;
          this.fileContent = '';
          this.fileDraft = '';
          this.fileEditing = false;
          this.structuredData = null;
          this.structuredTableName = '';
          this.fileError = previewBlocked ? 'Allow pop-ups to preview this page.' : '';
          this.fileMarkdown = kind === 'markdown';
          this.fileKey = this.fileIdentity(node);
          this.showingSearch = false;
          if (kind === 'pdf' || kind === 'image') {
            this.filePreviewUrl = '/api/workspace/raw?scope=' + encodeURIComponent(this.fileScope) + '&folder=' + encodeURIComponent(this.fileFolder) + '&path=' + encodeURIComponent(this.fileRel);
            this.filePath = name;
            return;
          }
          if (['csv', 'sqlite', 'docx'].includes(kind)) {
            await this.loadStructuredFile();
            return;
          }
          try {
            const data = await this.api('/api/workspace/file?scope=' + encodeURIComponent(this.fileScope) + '&folder=' + encodeURIComponent(this.fileFolder) + '&path=' + encodeURIComponent(this.fileRel));
            if (generation !== this.fileLoad) return;
            this.filePath = data.path;
            this.fileContent = data.content;
            this.fileDraft = data.content;
          } catch (error) {
            if (generation !== this.fileLoad) return;
            this.fileError = error.message;
          }
        },
        startFileEdit() {
          if (this.structuredKind) return;
          this.fileDraft = this.fileContent;
          this.fileError = '';
          this.fileEditing = true;
        },
        cancelFileEdit() {
          this.fileEditing = false;
          this.fileError = '';
        },
        async saveFile() {
          this.fileError = '';
          try {
            await this.api('/api/workspace/file', {
              method: 'POST',
              body: { scope: this.fileScope, folder: this.fileFolder, path: this.fileRel, content: this.fileDraft }
            });
            this.fileContent = this.fileDraft;
            this.fileEditing = false;
          } catch (error) {
            this.fileError = error.message;
          }
        },
        async loadStructuredFile() {
          this.structuredLoading = true;
          this.fileError = '';
          try {
            const data = await this.api('/api/workspace/structured?scope=' + encodeURIComponent(this.fileScope) + '&folder=' + encodeURIComponent(this.fileFolder) + '&path=' + encodeURIComponent(this.fileRel));
            this.structuredData = data.data || null;
            if (this.structuredKind === 'sqlite' && this.structuredData && this.structuredData.tables.length) {
              if (!this.structuredData.tables.some((table) => table.name === this.structuredTableName)) this.structuredTableName = this.structuredData.tables[0].name;
            }
          } catch (error) {
            this.fileError = error.message;
          } finally {
            this.structuredLoading = false;
          }
        },
        async saveStructuredFile() {
          if (!this.structuredData || this.structuredKind === 'sqlite') return;
          this.fileError = '';
          const body = {
            scope: this.fileScope,
            folder: this.fileFolder,
            path: this.fileRel,
            paragraphs: this.structuredData.paragraphs,
            tables: this.structuredData.tables,
            headers: this.structuredData.headers,
            rows: this.structuredData.rows
          };
          try {
            await this.api('/api/workspace/structured', { method: 'POST', body: body });
          } catch (error) {
            this.fileError = error.message;
          }
        },
        async saveSqliteAction(action, row) {
          this.fileError = '';
          try {
            await this.api('/api/workspace/structured', {
              method: 'POST',
              body: { scope: this.fileScope, folder: this.fileFolder, path: this.fileRel, table: this.structuredTableName, action: action, row: row }
            });
            await this.loadStructuredFile();
          } catch (error) {
            this.fileError = error.message;
          }
        },
        addCsvRow() {
          if (this.structuredData) this.structuredData.rows.push(this.structuredData.headers.map(() => ''));
        },
        deleteCsvRow(index) {
          if (this.structuredData) this.structuredData.rows.splice(index, 1);
        },
        addSqliteRow() {
          const table = this.selectedStructuredTable;
          if (!table) return;
          const row = {};
          table.columns.forEach((column) => { if (!column.pk) row[column.name] = ''; });
          this.saveSqliteAction('insert', row);
        },
        deleteSqliteRow(row) {
          this.saveSqliteAction('delete', row);
        },
        onPreviewError(event) {
          const current = this.filePreviewUrl;
          const shown = event && event.target ? event.target.src : '';
          if (!current || !shown) return;
          if (new URL(shown, location.href).href !== new URL(current, location.href).href) return;
          this.filePreviewUrl = '';
          this.fileError = 'Could not open that file.';
        },
        async downloadFile() {
          const name = this.fileName || 'file';
          if (this.filePreview && this.filePreviewUrl) {
            try {
              const res = await fetch(this.filePreviewUrl, { cache: 'no-store' });
              if (res.status === 401) {
                this.authed = false;
                return;
              }
              if (!res.ok) {
                const data = await res.json().catch(function () { return {}; });
                this.fileError = data.error || 'Could not download that file.';
                return;
              }
              this.saveBlob(name, await res.blob());
            } catch (error) {
              this.fileError = error.message;
            }
            return;
          }
          const blob = new Blob([this.fileEditing ? this.fileDraft : this.fileContent], { type: 'text/plain;charset=utf-8' });
          this.saveBlob(name, blob);
        },
        openFileInside(node) {
          if (!this.fileName || !node || !node.path) return false;
          if ((this.fileScope || '') !== (node.scope || '')) return false;
          if ((this.fileFolder || '') !== (node.folder || '')) return false;
          const rel = this.fileRel || '';
          return rel === node.path || rel.startsWith(node.path + '/');
        },
        openTreeMenu(payload) {
          if (!payload || !payload.node) return;
          const node = payload.node;
          const canCreate = node.type === 'dir';
          const canDelete = !!node.path;
          if (!canCreate && !canDelete) return;
          const height = 12 + (canCreate ? 34 : 0) + (canDelete ? 34 : 0);
          const x = Math.max(8, Math.min(payload.x, window.innerWidth - 168));
          const y = Math.max(8, Math.min(payload.y, window.innerHeight - height));
          this.treeMenu = { x: x, y: y, node: node };
        },
        async createSubfolder(node) {
          this.treeMenu = null;
          if (!node || node.type !== 'dir') return;
          const where = node.name || 'this folder';
          const raw = window.prompt('New subfolder in "' + where + '"');
          if (raw === null) return;
          const name = String(raw).trim();
          if (!name) return;
          this.treeError = '';
          this.markTreeOpen(node);
          try {
            await this.api('/api/workspace/mkdir', {
              method: 'POST',
              body: {
                scope: node.scope || 'project',
                folder: node.folder || '',
                path: node.path || '',
                name: name
              }
            });
            await this.loadTree();
          } catch (error) {
            this.treeError = error.message;
          }
        },
        async deleteTreeNode(node) {
          this.treeMenu = null;
          if (!node || !node.path) return;
          const name = node.name || (node.type === 'dir' ? 'this folder' : 'this file');
          const prompt = node.type === 'dir'
            ? 'Move "' + name + '" and everything inside to the agent trashbin?'
            : 'Move "' + name + '" to the agent trashbin?';
          if (!window.confirm(prompt)) return;
          this.treeError = '';
          try {
            await this.api('/api/workspace/delete', {
              method: 'POST',
              body: { scope: node.scope || 'project', folder: node.folder || '', path: node.path }
            });
            if (this.openFileInside(node)) {
              this.clearFilePreview();
              this.filePath = '';
              this.fileName = '';
              this.fileScope = '';
              this.fileFolder = '';
              this.fileRel = '';
              this.fileIsDir = false;
              this.fileContent = '';
              this.fileDraft = '';
              this.fileEditing = false;
              this.fileKey = '';
              this.structuredData = null;
              this.structuredTableName = '';
              this.fileMarkdown = false;
            }
            await this.loadTree();
            if (this.vaultOpen) {
              const data = await this.api('/api/workspace/vault');
              this.backups = data.backups;
              this.trash = data.trash;
            }
          } catch (error) {
            this.treeError = error.message;
          }
        },
        async moveTreeNode(payload) {
          const source = payload && payload.source;
          const dest = payload && payload.dest;
          if (!source || !source.path || !dest || dest.type !== 'dir') return;
          this.treeError = '';
          this.treeOverKey = '';
          dest.open = true;
          try {
            const data = await this.api('/api/workspace/move', {
              method: 'POST',
              body: {
                scope: source.scope || 'project',
                folder: source.folder || '',
                path: source.path,
                dest_scope: dest.scope || 'project',
                dest_folder: dest.folder || '',
                dest_path: dest.path || ''
              }
            });
            this.retargetOpenFile(source, data);
            await this.loadTree();
          } catch (error) {
            this.treeError = error.message;
          }
        },
        retargetOpenFile(source, moved) {
          if (!this.fileName || !moved || !this.openFileInside(source)) return;
          const suffix = (this.fileRel || '').slice((source.path || '').length);
          this.fileScope = moved.scope || 'project';
          this.fileFolder = moved.folder || '';
          this.fileRel = (moved.path || '') + suffix;
          this.fileKey = this.fileScope + '\n' + this.fileFolder + '\n' + this.fileRel;
          if (this.filePreviewUrl) {
            this.filePreviewUrl = '/api/workspace/raw?scope=' + encodeURIComponent(this.fileScope) + '&folder=' + encodeURIComponent(this.fileFolder) + '&path=' + encodeURIComponent(this.fileRel);
          }
        },
        async deleteFile() {
          if (!this.canTrashWorkspace) return;
          const name = this.fileName || (this.fileIsDir ? 'this folder' : 'this file');
          const prompt = this.fileIsDir
            ? 'Move "' + name + '" and everything inside to the agent trashbin?'
            : 'Move "' + name + '" to the agent trashbin?';
          if (!window.confirm(prompt)) return;
          this.fileError = '';
          try {
            await this.api('/api/workspace/delete', {
              method: 'POST',
              body: { scope: this.fileScope, folder: this.fileFolder, path: this.fileRel }
            });
            this.clearFilePreview();
            this.filePath = '';
            this.fileName = '';
            this.fileScope = '';
            this.fileFolder = '';
            this.fileRel = '';
            this.fileIsDir = false;
            this.fileContent = '';
            this.fileDraft = '';
            this.fileEditing = false;
            this.fileKey = '';
            await this.loadTree();
            if (this.vaultOpen) {
              const data = await this.api('/api/workspace/vault');
              this.backups = data.backups;
              this.trash = data.trash;
            }
          } catch (error) {
            this.fileError = error.message;
          }
        },
        saveBlob(name, content, type) {
          const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = name || 'file';
          link.click();
          URL.revokeObjectURL(url);
        },
        async onTranscriptClick(event) {
          const button = event.target.closest('.file-cite-dl');
          if (!button || !this.$refs.transcript || !this.$refs.transcript.contains(button)) return;
          event.preventDefault();
          const path = button.getAttribute('data-download') || '';
          if (path) {
            await this.downloadProjectFile(path, button);
            return;
          }
          const code = button.parentElement ? button.parentElement.querySelector('code') : null;
          this.saveBlob(button.getAttribute('data-name') || 'note.md', code ? code.textContent : '', 'text/markdown;charset=utf-8');
        },
        queueCitedFileCheck() {
          if (this._citeCheckTimer) clearTimeout(this._citeCheckTimer);
          this._citeCheckTimer = setTimeout(() => {
            this._citeCheckTimer = null;
            this.verifyCitedFiles();
          }, 120);
        },
        markCiteMissing(button, message) {
          if (!button) return;
          const cite = button.closest('.file-cite');
          if (!cite) return;
          cite.classList.add('missing');
          button.remove();
          let note = cite.querySelector('.file-cite-missing');
          if (!note) {
            note = document.createElement('span');
            note.className = 'file-cite-missing';
            cite.appendChild(note);
          }
          note.textContent = message || 'File does not exist.';
        },
        async verifyCitedFiles() {
          if (!this.$refs.transcript) return;
          await this.$nextTick();
          const root = this.$refs.transcript;
          const buttons = root.querySelectorAll('.file-cite-dl[data-download]:not([data-checked="1"])');
          for (let i = 0; i < buttons.length; i++) {
            const button = buttons[i];
            if (!root.contains(button)) continue;
            const path = button.getAttribute('data-download') || '';
            button.setAttribute('data-checked', '1');
            if (!path) continue;
            try {
              const data = await this.api('/api/workspace/exists?project_id=' + encodeURIComponent(this.projectId || 0) + '&path=' + encodeURIComponent(path));
              if (!data.exists) this.markCiteMissing(button);
            } catch (error) {
              button.removeAttribute('data-checked');
            }
          }
        },
        async downloadProjectFile(path, button) {
          const res = await fetch('/api/workspace/download?project_id=' + encodeURIComponent(this.projectId || 0) + '&path=' + encodeURIComponent(path), { cache: 'no-store' });
          if (res.status === 401) {
            this.authed = false;
            return;
          }
          if (!res.ok) {
            const data = await res.json().catch(function () { return {}; });
            const err = data.error || 'Could not download that file.';
            if (/not found/i.test(err)) {
              this.markCiteMissing(button, 'File does not exist.');
              return;
            }
            if (button) button.title = err;
            return;
          }
          const blob = await res.blob();
          const name = path.split('/').pop() || 'file';
          this.saveBlob(name, blob);
        },
        clearWorkspaceSearch() {
          this.wikiQuery = '';
          this.wikiResult = '';
          this.searchHits = [];
          this.showingSearch = false;
        },
        listedVault(items) {
          const query = this.wikiQuery.trim().toLowerCase();
          if (!query) return items || [];
          return (items || []).filter((item) => {
            const hay = [item.original, item.stored_as, item.relative_path, item.project_folder, item.kind].join(' ').toLowerCase();
            return hay.includes(query);
          });
        },
        async searchWorkspace() {
          if (this.vaultOpen) return;
          this.wikiResult = '';
          this.searchHits = [];
          const query = this.wikiQuery.trim();
          if (!query) {
            this.showingSearch = false;
            return;
          }
          this.fileEditing = false;
          this.showingSearch = true;
          const data = await this.api('/api/workspace/search', { method: 'POST', body: { query: query } });
          this.searchHits = data.results || [];
          if (!this.searchHits.length) this.wikiResult = 'No matches.';
        },
        async toggleVault() {
          this.vaultOpen = !this.vaultOpen;
          if (this.vaultOpen) {
            const data = await this.api('/api/workspace/vault');
            this.backups = data.backups;
            this.trash = data.trash;
          }
        },
        vaultRestored(kind, storedAs) {
          return !!this.restoredVault[kind + '\n' + storedAs];
        },
        async restoreItem(kind, storedAs) {
          const key = kind + '\n' + storedAs;
          if (this.restoredVault[key]) return;
          await this.api('/api/workspace/restore', { method: 'POST', body: { kind: kind, stored_as: storedAs } });
          this.restoredVault[key] = true;
          await this.loadTree();
        },
        async refreshStatus(quiet) {
          const params = new URLSearchParams();
          params.set('project_id', String(this.projectId || 0));
          const data = await this.api('/api/agents/status?' + params.toString(), { quiet: !!quiet });
          this.agents = data.agents;
          this.parallelWork = !!data.parallel;
          this.runStopping = !!data.stopping;
          this.heartbeatPaused = !!data.heartbeat_paused;
          this.syncDelegation();
          const busy = this.workingSubagents.length > 0;
          if (this.subagentWasBusy && !busy && !this.sending && this.tab === 'chat') {
            this.reloadMessages().catch(function () {});
          }
          this.subagentWasBusy = busy;
        },
        async refreshLogs(quiet) {
          const projectId = this.projectId || 0;
          if (this.logLatestProject !== projectId) {
            this.logLatest = {};
            this.logLatestProject = projectId;
          }
          const params = new URLSearchParams();
          params.set('project_id', String(projectId));
          if (this.logAgent) params.set('agent', this.logAgent);
          const logs = (await this.api('/api/agents/logs?' + params.toString(), { quiet: !!quiet })).logs.reverse();
          if (!this.logAgent) {
            const latest = {};
            logs.forEach((log) => {
              if (!latest[log.agent_name]) latest[log.agent_name] = log;
            });
            this.logLatest = latest;
          } else if (logs.length) {
            this.logLatest = Object.assign({}, this.logLatest, { [logs[0].agent_name]: logs[0] });
          }
          this.logs = logs;
        },
        async refreshLoop(quiet) {
          const projectId = this.projectId || 0;
          const params = new URLSearchParams();
          params.set('project_id', String(projectId));
          const logs = (await this.api('/api/agents/loop?' + params.toString(), { quiet: !!quiet })).logs;
          this.loopLogs = Array.isArray(logs) ? logs.slice().reverse() : [];
        },
        projectName(id) {
          const project = this.projects.find((item) => item.id === id);
          return project ? project.name : 'Missing project';
        },
        blankEmailForm() {
          return {
            project_id: this.projectId || (this.projects[0] ? this.projects[0].id : 0),
            from_name: '',
            from_email: '',
            smtp_host: '',
            smtp_port: 587,
            smtp_security: 'tls',
            username: '',
            password: ''
          };
        },
        async loadEmailAccounts() {
          const data = await this.api('/api/tools/email');
          this.emailAccounts = data.accounts || [];
          if (!this.emailForm.project_id && this.projects[0]) this.emailForm.project_id = this.projects[0].id;
        },
        async saveEmailAccount() {
          this.emailMessage = '';
          this.emailError = false;
          try {
            await this.api('/api/tools/email', { method: 'POST', body: this.emailForm });
            this.emailForm = this.blankEmailForm();
            await this.loadEmailAccounts();
            this.emailMessage = 'Mailbox saved.';
          } catch (error) {
            this.emailError = true;
            this.emailMessage = error.message;
          }
        },
        async deleteEmailAccount(account) {
          if (!window.confirm('Delete ' + account.from_email + '?')) return;
          this.emailMessage = '';
          this.emailError = false;
          await this.api('/api/tools/email/' + account.id + '/delete', { method: 'POST', body: {} });
          await this.loadEmailAccounts();
          this.emailMessage = 'Mailbox deleted.';
        },
        blankFtpForm() {
          return {
            project_id: this.projectId || (this.projects[0] ? this.projects[0].id : 0),
            label: '',
            host: '',
            port: 21,
            security: 'ftp',
            username: '',
            password: ''
          };
        },
        async loadFtpAccounts() {
          const data = await this.api('/api/tools/ftp');
          this.ftpAccounts = data.accounts || [];
          if (!this.ftpForm.project_id && this.projects[0]) this.ftpForm.project_id = this.projects[0].id;
        },
        async saveFtpAccount() {
          this.ftpMessage = '';
          this.ftpError = false;
          try {
            await this.api('/api/tools/ftp', { method: 'POST', body: this.ftpForm });
            this.ftpForm = this.blankFtpForm();
            await this.loadFtpAccounts();
            this.ftpMessage = 'FTP login saved.';
          } catch (error) {
            this.ftpError = true;
            this.ftpMessage = error.message;
          }
        },
        async loadMcpServers() {
          const data = await this.api('/api/tools/mcp');
          this.mcpServers = data.servers || [];
        },
        fillMcpPick(pick) {
          this.mcpMessage = '';
          this.mcpError = false;
          this.mcpForm = { label: pick.label, target: pick.target, env: pick.env };
        },
        async saveMcpServer() {
          this.mcpMessage = '';
          this.mcpError = false;
          try {
            await this.api('/api/tools/mcp', { method: 'POST', body: this.mcpForm });
            this.mcpForm = { label: '', target: '', env: '' };
            await this.loadMcpServers();
            this.mcpMessage = 'MCP server saved.';
          } catch (error) {
            this.mcpError = true;
            this.mcpMessage = error.message;
          }
        },
        async refreshMcpServer(server) {
          this.mcpMessage = '';
          this.mcpError = false;
          this.mcpBusyId = server.id;
          try {
            await this.api('/api/tools/mcp/' + server.id + '/refresh', { method: 'POST', body: {} });
            await this.loadMcpServers();
            this.mcpMessage = 'Tools loaded for ' + server.label + '.';
          } catch (error) {
            this.mcpError = true;
            this.mcpMessage = error.message;
          } finally {
            this.mcpBusyId = 0;
          }
        },
        async deleteMcpServer(server) {
          if (!window.confirm('Delete ' + server.label + '?')) return;
          this.mcpMessage = '';
          this.mcpError = false;
          await this.api('/api/tools/mcp/' + server.id + '/delete', { method: 'POST', body: {} });
          await this.loadMcpServers();
          this.mcpMessage = 'MCP server deleted.';
        },
        async deleteFtpAccount(account) {
          if (!window.confirm('Delete ' + account.label + '?')) return;
          this.ftpMessage = '';
          this.ftpError = false;
          await this.api('/api/tools/ftp/' + account.id + '/delete', { method: 'POST', body: {} });
          await this.loadFtpAccounts();
          this.ftpMessage = 'FTP login deleted.';
        },
        modelChoices(key) {
          const names = this.ollamaModels.map((model) => model.name).filter(Boolean);
          const current = String(this.settings[key] || '');
          if (current && names.indexOf(current) === -1) names.unshift(current);
          return names;
        },
        async loadUpdate() {
          try {
            this.updateInfo = await this.api('/api/setup/update');
          } catch (error) {
            this.updateInfo = null;
          }
        },
        async runUpdate() {
          if (!this.updateInfo || !this.updateInfo.available || this.updateInfo.blocked || this.updateBusy) return;
          this.updateBusy = true;
          this.updateMessage = 'Update started. The page reloads when it finishes.';
          try {
            await this.api('/api/setup/update', { method: 'POST', body: {} });
            this.waitForRestart();
          } catch (error) {
            this.updateMessage = error.message;
            this.updateBusy = false;
          }
        },
        async waitForRestart() {
          let sawDown = false;
          for (let attempt = 0; attempt < 40; attempt += 1) {
            await new Promise(function (resolve) { setTimeout(resolve, 1500); });
            let up = false;
            try {
              const res = await fetch('/api/session', { cache: 'no-store' });
              up = res.ok;
            } catch (error) {
              up = false;
            }
            if (!up) sawDown = true;
            if (sawDown && up) {
              location.reload();
              return;
            }
          }
          location.reload();
        },
        async restartApp() {
          if (this.restarting) return;
          if (!window.confirm('Restart the application? Loaded models are cleared from memory and the current reply stops.')) return;
          this.restartError = '';
          this.restarting = true;
          try {
            await this.api('/api/setup/restart', { method: 'POST', body: {} });
            this.waitForRestart();
          } catch (error) {
            this.restartError = error.message;
            this.restarting = false;
          }
        },
        async saveSetup() {
          this.setupMessage = '';
          const body = {
            model_mode: this.settings.model_mode,
            local_model: this.settings.local_model,
            cpu_failsafe_model: this.settings.cpu_failsafe_model,
            cloud_base_url: this.settings.cloud_base_url,
            cloud_model: this.settings.cloud_model,
            cloud_api_use: this.settings.cloud_api_use,
            cloud_max_turns: Number(this.settings.cloud_max_turns),
            chat_font_size: this.chatFontPx,
            ai_act_applies: this.settings.ai_act_applies || ''
          };
          if (this.cloudKeyDraft) body.cloud_api_key = this.cloudKeyDraft;
          const data = await this.api('/api/setup', { method: 'POST', body: body });
          this.applySettings(data);
          this.cloudKeyDraft = '';
          this.setupMessage = 'Saved.';
          await this.refreshModelLoad();
        },
        async clearCloudKey() {
          this.setupMessage = '';
          const data = await this.api('/api/setup', {
            method: 'POST',
            body: {
              model_mode: this.settings.model_mode,
              cloud_api_use: this.settings.cloud_api_use,
              clear_cloud_api_key: true
            }
          });
          this.applySettings(data);
          this.cloudKeyDraft = '';
          this.setupMessage = 'Saved.';
        },
        async testProvider() {
          this.providerTestBusy = true;
          this.providerTestMessage = '';
          this.providerTestError = false;
          try {
            const data = await this.api('/api/setup/provider-test', { method: 'POST', body: {} });
            this.providerTestMessage = data.message || 'Success. The external model replied.';
          } catch (error) {
            this.providerTestError = true;
            this.providerTestMessage = error.message;
          } finally {
            this.providerTestBusy = false;
          }
        },
        async loadOllamaModels() {
          try {
            const data = await this.api('/api/setup/models');
            this.ollamaModels = data.models || [];
            this.ollamaError = data.error || '';
          } catch (error) {
            this.ollamaModels = [];
            this.ollamaError = error.message;
          }
        },
        async pullOllamaModel() {
          const name = this.ollamaPullName.trim();
          if (!name || this.ollamaBusy) return;
          this.ollamaBusy = true;
          this.ollamaInstallError = '';
          this.ollamaProgress = 'Starting download of ' + name + '…';
          try {
            const res = await fetch('/api/setup/models/pull', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: name })
            });
            if (res.status === 401) {
              this.authed = false;
              return;
            }
            if (!res.ok || !res.body) {
              const data = await res.json().catch(function () { return {}; });
              throw new Error(data.error || 'Could not install the model.');
            }
            const installed = await this.readModelPull(res.body);
            this.ollamaPullName = '';
            this.ollamaProgress = (installed || name) + ' is installed.';
            await this.loadOllamaModels();
          } catch (error) {
            this.ollamaInstallError = error.message;
            this.ollamaProgress = '';
          } finally {
            this.ollamaBusy = false;
          }
        },
        async readModelPull(body) {
          const reader = body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          let finished = false;
          let installed = '';
          const take = (raw) => {
            if (!raw || raw.charAt(0) === ':') return;
            let event = 'message';
            const dataLines = [];
            raw.split('\n').forEach((line) => {
              if (line.indexOf('event:') === 0) event = line.slice(6).trim();
              if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim());
            });
            if (!dataLines.length) return;
            let data = {};
            try { data = JSON.parse(dataLines.join('\n')); } catch (error) { return; }
            if (event === 'error') throw new Error(data.error || 'Could not install the model.');
            if (event === 'done') {
              finished = true;
              if (data.name) installed = data.name;
            }
            if (event === 'progress') {
              let text = data.status || 'Downloading…';
              if (data.total && data.completed != null) {
                text = 'Downloading ' + Math.min(100, Math.round(data.completed / data.total * 100)) + '%';
              }
              this.ollamaProgress = text;
            }
          };
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            buf += decoder.decode(chunk.value, { stream: true });
            const parts = buf.split('\n\n');
            buf = parts.pop() || '';
            parts.forEach(take);
          }
          if (buf.trim()) take(buf);
          if (!finished) throw new Error('The download stopped before it finished.');
          return installed;
        },
        async deleteOllamaModel(model) {
          if (this.ollamaBusy || model.protected) return;
          if (!window.confirm('Delete ' + model.name + ' from Ollama?')) return;
          this.ollamaBusy = true;
          this.ollamaError = '';
          this.ollamaProgress = '';
          try {
            await this.api('/api/setup/models/delete', { method: 'POST', body: { name: model.name } });
            await this.loadOllamaModels();
          } catch (error) {
            this.ollamaError = error.message;
          } finally {
            this.ollamaBusy = false;
          }
        },
        async setSystemControl(enabled) {
          this.systemControlMessage = '';
          this.systemControlError = false;
          try {
            const body = { enabled: !!enabled };
            if (enabled) body.password = this.systemControlPassword;
            const data = await this.api('/api/setup/system-control', { method: 'POST', body: body });
            this.applySettings(data);
            this.systemControlPassword = '';
            this.systemControlMessage = enabled ? 'Full system control is on.' : 'Full system control is off.';
          } catch (error) {
            this.systemControlError = true;
            this.systemControlMessage = error.message;
          }
        },
        async changePassword() {
          this.passwordMessage = '';
          try {
            await this.api('/api/setup/password', { method: 'POST', body: this.passwordForm });
            this.passwordForm = { current: '', next: '', confirm: '' };
            this.passwordMessage = 'Password updated.';
          } catch (error) {
            this.passwordMessage = error.message;
          }
        },
        ensureSkillSelection() {
          if (this.skillCreating) return;
          if (this.selectedSkillId && this.skills.some((skill) => skill.id === this.selectedSkillId)) return;
          const first = this.sortedSkills[0];
          this.selectedSkillId = first ? first.id : 0;
          this.skillEditing = false;
        },
        openSkill(skill) {
          this.skillCreating = false;
          this.skillEditing = false;
          this.skillError = '';
          this.selectedSkillId = skill.id;
        },
        newSkill() {
          this.skillError = '';
          this.skillCreating = true;
          this.skillEditing = true;
          this.skillForm = {
            name: 'my_skill',
            description: 'What this skill does and when to use it.',
            source: "---\nname: my_skill\ndescription: What this skill does and when to use it.\nversion: 0.1.0\n---\n\n# My skill\n\n## When to Use\n\n## Procedure\n\n## Pitfalls\n\n## Verification\n",
            script: '',
            lang: 'php',
            is_active: 1
          };
        },
        editSkill(skill) {
          if (!skill || skill.created_by === 'system') return;
          this.skillError = '';
          this.skillCreating = false;
          this.skillEditing = true;
          this.selectedSkillId = skill.id;
          this.skillForm = {
            id: skill.id,
            name: skill.name,
            description: skill.description,
            source: skill.source || '',
            script: skill.script || '',
            lang: skill.script_lang || 'php',
            is_active: skill.is_active
          };
        },
        cancelSkillEdit() {
          this.skillCreating = false;
          this.skillEditing = false;
          this.skillError = '';
          this.ensureSkillSelection();
        },
        async saveSkillForm() {
          this.skillError = '';
          try {
            const data = await this.api('/api/skills', { method: 'POST', body: this.skillForm });
            this.skills = (await this.api('/api/skills')).skills;
            this.skillCreating = false;
            this.skillEditing = false;
            this.selectedSkillId = data.skill && data.skill.id ? data.skill.id : 0;
            this.ensureSkillSelection();
          } catch (error) {
            this.skillError = error.message;
          }
        },
        async toggleSkill(skill, active) {
          await this.api('/api/skills/' + skill.id + '/toggle', { method: 'POST', body: { active: active } });
          skill.is_active = active ? 1 : 0;
        },
        async deleteSkill(skill) {
          if (skill.created_by === 'system') return;
          if (!window.confirm('Delete ' + skill.name + '?')) return;
          this.skillError = '';
          try {
            await this.api('/api/skills/' + skill.id + '/delete', { method: 'POST', body: {} });
            this.skills = (await this.api('/api/skills')).skills;
            if (this.selectedSkillId === skill.id) this.selectedSkillId = 0;
            this.skillEditing = false;
            this.skillCreating = false;
            this.ensureSkillSelection();
          } catch (error) {
            this.skillError = error.message;
          }
        },
        async refreshHealth() {
          try {
            const usage = await this.api('/api/setup/health', { quiet: true });
            if (this.selectHold) return;
            this.hardware = Object.assign({}, this.hardware || {}, { usage: usage });
          } catch (error) {}
        },
        async refreshModelLoad(quiet) {
          try {
            const load = await this.api('/api/model/load', { quiet: !!quiet });
            if (this.selectHold) return;
            this.modelLoad = load;
            if (this.modelLoad && typeof this.modelLoad.cpu === 'boolean' && this.settings && this.settings.model_mode !== 'cpu_failsafe') {
              this.settings.cpu_fallback = this.modelLoad.cpu ? '1' : '0';
            }
            if (this.modelLoad && (this.modelLoad.ready === true || this.modelLoad.error)) {
              this.awaitingModel = false;
              this.slowReply = false;
              this.clearSlowTimer();
            }
          } catch (error) {
            if (this.selectHold) return;
            if (this.modelLoad && this.modelLoad.ready === true) return;
            this.modelLoad = { ready: false, percent: this.modelLoad ? this.modelLoad.percent : 0, model: this.modelLoad ? this.modelLoad.model : '', error: error.message, scratch: true };
            this.awaitingModel = false;
          }
        },
        eventSelect(event) {
          const target = event && event.target;
          if (!target || typeof target.closest !== 'function') return null;
          if (target.tagName === 'SELECT') return target;
          const label = target.closest('label');
          return label ? label.querySelector('select') : null;
        },
        holdSelectRefresh(event) {
          if (this.tab !== 'setup') return;
          if (this.eventSelect(event)) {
            clearTimeout(this._selectHoldTimer);
            if (!this.selectHold) this._selectOpenedAt = Date.now();
            this.selectHold = true;
            return;
          }
          if (!this.selectHold) return;
          if (event.type !== 'pointerdown' && event.type !== 'focusin') return;
          this.queueSelectRelease();
        },
        releaseSelectRefresh(event) {
          if (this.tab !== 'setup' || !this.selectHold || !event || !event.target || event.target.tagName !== 'SELECT') return;
          if (event.type === 'focusout' && Date.now() - (this._selectOpenedAt || 0) < 150) return;
          if (event.type === 'change' && document.activeElement === event.target) return;
          this.queueSelectRelease();
        },
        queueSelectRelease() {
          clearTimeout(this._selectHoldTimer);
          this._selectHoldTimer = setTimeout(() => {
            this.selectHold = false;
          }, 400);
        },
        workflowTriggerLabel(item) {
          if (!item) return 'manual';
          if (item.trigger_kind === 'schedule') return item.trigger_interval || 'schedule';
          return 'manual';
        },
        workflowLastRunLabel(item) {
          const run = item && (item.last_run || (item.runs && item.runs[0]));
          if (!run) return 'No runs yet';
          return 'Last run · ' + run.status;
        },
        workflowNode() {
          if (!this.workflow || !this.workflowSelected) return null;
          return (this.workflow.nodes || []).find((node) => node.node_key === this.workflowSelected) || null;
        },
        workflowWaitRun() {
          const run = this.workflow && this.workflow.last_run;
          return run && run.status === 'waiting' ? run : null;
        },
        wfNodeMark(node) {
          const marks = { trigger: '▶', agent: 'A', skill: 'S', mcp: 'M', condition: '?', merge: '⋃', human: 'H', end: '■' };
          return marks[node.type] || '•';
        },
        wfCanvasSize() {
          let w = 960;
          let h = 520;
          ((this.workflow && this.workflow.nodes) || []).forEach((node) => {
            w = Math.max(w, Number(node.pos_x) + 220);
            h = Math.max(h, Number(node.pos_y) + 160);
          });
          return { w: w, h: h };
        },
        wfNodeByKey(key) {
          return ((this.workflow && this.workflow.nodes) || []).find((node) => node.node_key === key) || null;
        },
        wfNodeWidth(node) {
          return node && node.type === 'trigger' ? 176 : 148;
        },
        wfEdgePath(edge) {
          const from = this.wfNodeByKey(edge.from_key);
          const to = this.wfNodeByKey(edge.to_key);
          if (!from || !to) return '';
          const x1 = Number(from.pos_x) + this.wfNodeWidth(from);
          const y1 = Number(from.pos_y) + (from.type === 'trigger' ? 59 : 36);
          const x2 = Number(to.pos_x);
          const y2 = Number(to.pos_y) + 36;
          const dx = Math.max(40, Math.abs(x2 - x1) / 2);
          return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2;
        },
        wfConnectPath() {
          if (!this.wfConnect) return '';
          const from = this.wfNodeByKey(this.wfConnect.from);
          if (!from) return '';
          const x1 = Number(from.pos_x) + this.wfNodeWidth(from);
          const y1 = Number(from.pos_y) + (from.type === 'trigger' ? 59 : 36);
          const x2 = this.wfPointer.x;
          const y2 = this.wfPointer.y;
          const dx = Math.max(40, Math.abs(x2 - x1) / 2);
          return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2;
        },
        wfRunNode(key) {
          const run = this.workflow && this.workflow.last_run;
          if (!run || !run.nodes) return null;
          return run.nodes.find((node) => node.node_key === key) || null;
        },
        wfNodeClass(node) {
          const row = this.wfRunNode(node.node_key);
          return row ? 'run-' + row.status : '';
        },
        wfNodeResult(key) {
          const row = this.wfRunNode(key);
          return row && row.result ? row.result : '';
        },
        wfEdgeTaken(edge) {
          const from = this.wfRunNode(edge.from_key);
          const to = this.wfRunNode(edge.to_key);
          if (!from || !to || to.status === 'skipped') return false;
          if (edge.condition && from.chosen_edge && edge.condition !== from.chosen_edge) return false;
          return from.status === 'done' && (to.status === 'done' || to.status === 'waiting' || to.status === 'failed');
        },
        wfEdgeSkipped(edge) {
          const to = this.wfRunNode(edge.to_key);
          return !!(to && to.status === 'skipped');
        },
        wfAddMenuStyle() {
          const node = this.wfNodeByKey(this.wfAddFrom);
          if (!node) return {};
          return { left: (Number(node.pos_x) + 160) + 'px', top: (Number(node.pos_y) + 70) + 'px' };
        },
        canvasPoint(event) {
          const canvas = this.$refs.wfCanvas;
          if (!canvas) return { x: 0, y: 0 };
          const box = canvas.getBoundingClientRect();
          return { x: event.clientX - box.left + canvas.scrollLeft, y: event.clientY - box.top + canvas.scrollTop };
        },
        ensureNodeConfig(node) {
          if (!node.config || typeof node.config !== 'object') node.config = {};
          if (node.type === 'agent' && !node.config.agent) node.config.agent = 'researcher';
          if (node.type === 'condition' && !node.config.op) node.config.op = 'not_empty';
          if (node.type === 'human' && node.config.assignee_user_id) node.config.assignee_user_id = Number(node.config.assignee_user_id);
          return node;
        },
        workflowFieldFocused() {
          const el = document.activeElement;
          return !!(el && el.closest && el.closest('.workflow-meta, .wf-inspector'));
        },
        async loadWorkflows(quiet) {
          this.workflowError = quiet ? this.workflowError : '';
          if (!this.projectId) {
            this.workflows = [];
            this.workflow = null;
            return;
          }
          try {
            const data = await this.api('/api/workflows?project_id=' + this.projectId);
            this.workflows = data.workflows || [];
            if (this.workflow) {
              const fresh = this.workflows.find((item) => item.id === this.workflow.id);
              if (fresh && !this.wfDrag && !this.wfConnect && !this.workflowFieldFocused()) {
                this.workflow = fresh;
                (this.workflow.nodes || []).forEach((node) => this.ensureNodeConfig(node));
              } else if (!fresh) {
                this.workflow = null;
                this.workflowSelected = '';
              }
            }
          } catch (error) {
            if (!quiet) this.workflowError = error.message;
          }
        },
        async openWorkflow(id) {
          this.workflowError = '';
          this.wfAddFrom = '';
          try {
            const data = await this.api('/api/workflows/' + id);
            this.workflow = data.workflow;
            (this.workflow.nodes || []).forEach((node) => this.ensureNodeConfig(node));
            this.workflowSelected = '';
          } catch (error) {
            this.workflowError = error.message;
          }
        },
        async newWorkflow() {
          if (!this.projectId) return;
          this.workflowBusy = true;
          this.workflowError = '';
          try {
            const data = await this.api('/api/workflows', {
              method: 'POST',
              body: { project_id: this.projectId, title: 'New workflow', description: '', trigger_kind: 'manual' }
            });
            await this.loadWorkflows();
            await this.openWorkflow(data.workflow.id);
          } catch (error) {
            this.workflowError = error.message;
          } finally {
            this.workflowBusy = false;
          }
        },
        workflowPayload() {
          const nodes = (this.workflow.nodes || []).map((node) => {
            if (node.type !== 'trigger') return node;
            return Object.assign({}, node, {
              title: this.workflow.trigger_kind === 'schedule' ? 'Schedule' : 'Manual start',
              config: {
                kind: this.workflow.trigger_kind,
                trigger_kind: this.workflow.trigger_kind,
                interval: this.workflow.trigger_interval,
                trigger_interval: this.workflow.trigger_interval,
                schedule_time: this.workflow.schedule_time
              }
            });
          });
          return {
            title: this.workflow.title,
            description: this.workflow.description,
            active: this.workflow.active ? 1 : 0,
            trigger_kind: this.workflow.trigger_kind,
            trigger_interval: this.workflow.trigger_interval,
            schedule_time: this.workflow.schedule_time,
            nodes: nodes,
            edges: this.workflow.edges
          };
        },
        setWorkflowTrigger(kind) {
          if (!this.workflow) return;
          this.workflow.trigger_kind = kind === 'schedule' ? 'schedule' : 'manual';
          if (this.workflow.trigger_kind === 'schedule' && (!this.workflow.trigger_interval || this.workflow.trigger_interval === 'none')) {
            this.workflow.trigger_interval = 'daily';
          }
          const trigger = (this.workflow.nodes || []).find((node) => node.type === 'trigger');
          if (trigger) {
            trigger.title = this.workflow.trigger_kind === 'schedule' ? 'Schedule' : 'Manual start';
            this.workflowSelected = trigger.node_key;
          }
          this.saveOpenWorkflow();
        },
        clearWorkflowNode() {
          this.workflowSelected = '';
          this.wfAddFrom = '';
        },
        async saveOpenWorkflow() {
          if (!this.workflow) return;
          this.workflowError = '';
          try {
            const data = await this.api('/api/workflows/' + this.workflow.id, { method: 'PATCH', body: this.workflowPayload() });
            this.workflow = data.workflow;
            (this.workflow.nodes || []).forEach((node) => this.ensureNodeConfig(node));
            await this.loadWorkflows(true);
          } catch (error) {
            this.workflowError = error.message;
          }
        },
        async setWorkflowActive(active) {
          if (!this.workflow) return;
          this.workflow.active = active ? 1 : 0;
          await this.saveOpenWorkflow();
        },
        async deleteOpenWorkflow() {
          if (!this.workflow) return;
          this.workflowBusy = true;
          try {
            await this.api('/api/workflows/' + this.workflow.id + '/delete', { method: 'POST', body: {} });
            this.workflow = null;
            this.workflowSelected = '';
            await this.loadWorkflows();
          } catch (error) {
            this.workflowError = error.message;
          } finally {
            this.workflowBusy = false;
          }
        },
        async runOpenWorkflow() {
          if (!this.workflow) return;
          this.workflowBusy = true;
          this.workflowError = '';
          try {
            await this.saveOpenWorkflow();
            await this.api('/api/workflows/' + this.workflow.id + '/run', { method: 'POST', body: {} });
            await this.openWorkflow(this.workflow.id);
          } catch (error) {
            this.workflowError = error.message;
          } finally {
            this.workflowBusy = false;
          }
        },
        async approveOpenWorkflow() {
          const run = this.workflowWaitRun();
          if (!run) return;
          this.workflowBusy = true;
          try {
            await this.api('/api/workflows/runs/' + run.id + '/approve', { method: 'POST', body: {} });
            await this.openWorkflow(this.workflow.id);
          } catch (error) {
            this.workflowError = error.message;
          } finally {
            this.workflowBusy = false;
          }
        },
        selectWorkflowNode(key) {
          this.workflowSelected = key;
          this.wfAddFrom = '';
        },
        openWfAdd(fromKey, condition) {
          this.wfAddFrom = fromKey;
          this.wfAddCond = condition || '';
        },
        nextNodeKey(type) {
          let n = 1;
          const used = {};
          (this.workflow.nodes || []).forEach((node) => { used[node.node_key] = true; });
          while (used[type + n]) n += 1;
          return type + n;
        },
        async addWorkflowNode(type) {
          if (!this.workflow || !this.wfAddFrom) return;
          const from = this.wfNodeByKey(this.wfAddFrom);
          const key = this.nextNodeKey(type);
          const node = this.ensureNodeConfig({
            node_key: key,
            type: type,
            title: type === 'end' ? 'End' : type.charAt(0).toUpperCase() + type.slice(1),
            config: {},
            pos_x: from ? Number(from.pos_x) + 220 : 300,
            pos_y: from ? Number(from.pos_y) + (this.wfAddCond === 'no' ? 120 : this.wfAddCond === 'yes' ? -40 : 0) : 160
          });
          this.workflow.nodes.push(node);
          this.workflow.edges.push({ from_key: this.wfAddFrom, to_key: key, condition: this.wfAddCond });
          this.workflowSelected = key;
          this.wfAddFrom = '';
          this.wfAddCond = '';
          await this.saveOpenWorkflow();
        },
        async removeWorkflowNode(key) {
          if (!this.workflow || key === 'trigger') return;
          this.workflow.nodes = this.workflow.nodes.filter((node) => node.node_key !== key);
          this.workflow.edges = this.workflow.edges.filter((edge) => edge.from_key !== key && edge.to_key !== key);
          this.workflowSelected = '';
          await this.saveOpenWorkflow();
        },
        onWfNodeDown(node, event) {
          if (event.button !== 0) return;
          if (event.target.closest('.wf-handle, .wf-plus, .wf-add-menu, .wf-trigger-choices')) return;
          const point = this.canvasPoint(event);
          this.wfDrag = { key: node.node_key, dx: point.x - Number(node.pos_x), dy: point.y - Number(node.pos_y) };
          event.currentTarget.setPointerCapture(event.pointerId);
        },
        startWfConnect(node, condition, event) {
          event.preventDefault();
          this.wfConnect = { from: node.node_key, condition: condition || '' };
          this.wfPointer = this.canvasPoint(event);
        },
        onWfPointerMove(event) {
          const point = this.canvasPoint(event);
          this.wfPointer = point;
          if (this.wfDrag) {
            const node = this.wfNodeByKey(this.wfDrag.key);
            if (!node) return;
            node.pos_x = Math.max(16, point.x - this.wfDrag.dx);
            node.pos_y = Math.max(16, point.y - this.wfDrag.dy);
          }
        },
        async onWfPointerUp(event) {
          if (this.wfConnect) {
            const point = this.canvasPoint(event);
            const hit = (this.workflow.nodes || []).find((node) => {
              const width = this.wfNodeWidth(node);
            const height = node.type === 'trigger' ? 108 : 78;
            return point.x >= node.pos_x && point.x <= node.pos_x + width && point.y >= node.pos_y && point.y <= node.pos_y + height;
            });
            if (hit && hit.node_key !== this.wfConnect.from) {
              const exists = this.workflow.edges.some((edge) => edge.from_key === this.wfConnect.from && edge.to_key === hit.node_key && edge.condition === this.wfConnect.condition);
              if (!exists) this.workflow.edges.push({ from_key: this.wfConnect.from, to_key: hit.node_key, condition: this.wfConnect.condition });
              await this.saveOpenWorkflow();
            }
            this.wfConnect = null;
          }
          if (this.wfDrag) {
            this.wfDrag = null;
            await this.saveOpenWorkflow();
          }
        },
        startPoll() {
          this.stopPoll();
          this.pollTimer = setInterval(() => {
            if (!this.authed) {
              this.selectHold = false;
              return;
            }
            if (this.tab !== 'setup') this.selectHold = false;
            if (this.selectHold) return;
            if (!document.hidden) {
              this.refreshModelLoad(true).then(() => this.maybeSendProjectOpener()).catch(function () {});
              if (this.tab === 'tasks') this.reloadTasks();
              if (this.tab === 'workflows') this.loadWorkflows(true).catch(function () {});
              if (this.tab === 'research' && this.researchBoard && (this.researchBoard.active || this.researchBoard.running) && !this.researchFieldFocused()) {
                this.researchPoll += 1;
                if (this.researchPoll >= 3) {
                  this.researchPoll = 0;
                  this.loadResearchBoard(true).catch(function () {});
                }
              }
              if (this.compressArmed && !this.sending && this.tab === 'chat') this.reloadMessages().catch(function () {});
              if (this.tab === 'chat' && !this.sending) {
                const last = this.messages[this.messages.length - 1];
                if (last && this.scheduledText(last)) {
                  this.scheduledPoll += 1;
                  if (this.scheduledPoll >= 3) {
                    this.scheduledPoll = 0;
                    this.reloadMessages().catch(function () {});
                  }
                } else {
                  this.scheduledPoll = 0;
                }
              }
              if (this.settings && this.settings.hitl_external_actions === '1' && (this.tab === 'chat' || this.sending)) {
                this.refreshPendingActions().catch(function () {});
              }
              if (this.tab === 'setup') {
                this.healthTick += 1;
                if (this.healthTick >= 5) {
                  this.healthTick = 0;
                  this.refreshHealth();
                }
              }
            }
            if (this.tab === 'chat' || this.tab === 'agents') {
              this.refreshStatus(true).catch(function () {});
            }
            if (this.tab === 'agents') {
              this.refreshLogs(true).catch(function () {});
              this.refreshLoop(true).catch(function () {});
              if (!document.hidden) this.refreshPendingActions().catch(function () {});
            }
          }, 1000);
        },
        stopPoll() {
          if (this.pollTimer) clearInterval(this.pollTimer);
          this.pollTimer = null;
          clearTimeout(this._selectHoldTimer);
          this.selectHold = false;
        },
        toggleAllBackup(on) {
          this.backupFolders = on ? this.projects.map((project) => project.folder_name) : [];
        },
        async downloadBackup() {
          if (this.backupBusy || !this.backupFolders.length) return;
          this.backupError = '';
          this.backupBusy = true;
          try {
            const res = await fetch('/api/setup/backup', {
              method: 'POST',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ folders: this.backupFolders })
            });
            if (res.status === 401) {
              this.authed = false;
              throw new Error('Unauthorized');
            }
            if (!res.ok) {
              const data = await res.json().catch(function () { return {}; });
              throw new Error(data.error || 'Could not create the backup.');
            }
            const blob = await res.blob();
            const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
            const name = match ? match[1] : 'danaco-backup.zip';
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
          } catch (error) {
            this.backupError = error.message;
          } finally {
            this.backupBusy = false;
          }
        },
        async stageRestore(event) {
          const input = event.target;
          const file = input.files && input.files[0];
          input.value = '';
          if (!file || this.restoreBusy) return;
          this.restoreError = '';
          this.restoreMessage = '';
          this.restoreChoices = {};
          this.restoreConflicts = [];
          this.restoreBusy = true;
          try {
            const body = new FormData();
            body.append('file', file);
            const res = await fetch('/api/setup/backup/preview', { method: 'POST', cache: 'no-store', body: body });
            const data = await res.json().catch(function () { return {}; });
            if (res.status === 401) {
              this.authed = false;
              throw new Error(data.error || 'Unauthorized');
            }
            if (!res.ok) throw new Error(data.error || 'Could not read that backup.');
            this.restoreToken = data.token || '';
            this.restoreCount = (data.projects || []).length;
            if (data.conflicts && data.conflicts.length) {
              const choices = {};
              data.conflicts.forEach(function (item) { choices[item.folder] = ''; });
              this.restoreChoices = choices;
              this.restoreConflicts = data.conflicts;
              return;
            }
            await this.finishRestore();
          } catch (error) {
            this.restoreError = error.message;
          } finally {
            this.restoreBusy = false;
          }
        },
        restoreReady() {
          return this.restoreConflicts.every((item) => ['overwrite', 'ignore', 'keep'].includes(this.restoreChoices[item.folder]));
        },
        async confirmRestore() {
          if (this.restoreBusy || !this.restoreReady()) return;
          this.restoreError = '';
          this.restoreBusy = true;
          try {
            await this.finishRestore();
          } catch (error) {
            this.restoreError = error.message;
          } finally {
            this.restoreBusy = false;
          }
        },
        async finishRestore() {
          const data = await this.api('/api/setup/backup/restore', {
            method: 'POST',
            body: { token: this.restoreToken, choices: this.restoreChoices }
          });
          this.restoreToken = '';
          this.restoreMessage = (data.lines || []).join(' ');
          this.restoreConflicts = [];
          await this.reloadProjects();
        },
        async cancelRestore() {
          const token = this.restoreToken;
          this.restoreConflicts = [];
          this.restoreChoices = {};
          this.restoreToken = '';
          this.restoreError = '';
          if (!token) return;
          try {
            await this.api('/api/setup/backup/cancel', { method: 'POST', body: { token: token } });
          } catch (error) {
          }
        },
        async reloadProjects() {
          const previous = this.projectId;
          const data = await this.api('/api/projects');
          this.projects = data.projects;
          if (this.projectId !== 0 && !this.projects.some((project) => project.id === this.projectId)) {
            this.projectId = 0;
          }
          this.backupFolders = this.backupFolders.filter((folder) => this.projects.some((project) => project.folder_name === folder));
          if (this.tab === 'setup') {
            await this.loadEmailAccounts();
            await this.loadFtpAccounts();
          }
          if (this.projectId !== previous) await this.onProjectChange();
        }
      }
    });

    app.component('activity-trace', {
      name: 'activity-trace',
      props: {
        thinking: { type: Array, default: function () { return []; } },
        tools: { type: Array, default: function () { return []; } },
        open: { type: Object, default: function () { return {}; } },
        prefix: { type: String, default: '' },
        cpu: { type: Boolean, default: false }
      },
      emits: ['toggle'],
      methods: {
        label(name) {
          let label = 'Agent';
          if (name === 'scheduler') label = 'Task manager';
          else if (name === 'orchestrator') label = 'Main agent';
          else {
            const text = String(name || '');
            if (text) label = text.charAt(0).toUpperCase() + text.slice(1);
          }
          if (this.cpu && (name === 'orchestrator' || name === 'scheduler')) return label + ' (CPU)';
          return label;
        },
        body(tool) {
          let text = 'Arguments\n' + JSON.stringify(tool.args || {}, null, 2);
          let result = String(tool.result || '');
          if (result.startsWith('Tool error: ')) result = 'Error: ' + result.slice('Tool error: '.length);
          else if (result && !result.startsWith('Error:') && /did not reply|not finish/i.test(result)) result = 'Error: ' + result;
          if (result) text += '\n\nResult\n' + result;
          return text;
        }
      },
      template: '<div v-if="thinking.length || tools.length" class="trace"><div v-for="(block, index) in thinking" :key="prefix + \'t\' + index" class="trace-item"><button type="button" class="trace-toggle" @click="$emit(\'toggle\', prefix + \'t\' + index)">{{ open[prefix + \'t\' + index] ? "▾" : "▸" }} {{ label(block.agent) }} thinking</button><pre v-if="open[prefix + \'t\' + index]" class="trace-body">{{ block.text }}</pre></div><div v-for="(tool, index) in tools" :key="prefix + \'c\' + index" class="trace-item"><button type="button" class="trace-toggle" @click="$emit(\'toggle\', prefix + \'c\' + index)">{{ open[prefix + \'c\' + index] ? "▾" : "▸" }} {{ label(tool.agent) }} · {{ tool.name }}</button><pre v-if="open[prefix + \'c\' + index]" class="trace-body">{{ body(tool) }}</pre></div></div>'
    });
    app.component('file-tree', {
      name: 'file-tree',
      props: {
        nodes: { type: Array, default: function () { return []; } },
        selected: { type: String, default: '' },
        overKey: { type: String, default: '' }
      },
      emits: ['open', 'menu', 'move', 'hover'],
      data: function () {
        return { dropped: false };
      },
      methods: {
        key(node) {
          return (node.scope || '') + '\n' + (node.folder || '') + '\n' + (node.path || '');
        },
        toggle(node, event) {
          if (node.type !== 'dir') return;
          event.stopPropagation();
          node.open = !node.open;
        },
        onClick(node) {
          if (this.dropped) {
            this.dropped = false;
            return;
          }
          if (node.type === 'dir') node.open = !node.open;
          this.$emit('open', node);
        },
        onMenu(node, event) {
          event.preventDefault();
          event.stopPropagation();
          if (node.type !== 'dir' && !node.path) return;
          this.$emit('menu', {
            x: event.clientX,
            y: event.clientY,
            node: {
              name: node.name || '',
              path: node.path || '',
              type: node.type || 'file',
              scope: node.scope || 'project',
              folder: node.folder || ''
            }
          });
        },
        canDrop(node) {
          const source = treeDrag;
          if (!source || !source.path || !node || node.type !== 'dir') return false;
          if ((source.scope || '') === (node.scope || '') && (source.folder || '') === (node.folder || '')) {
            const parent = source.path.indexOf('/') === -1 ? '' : source.path.slice(0, source.path.lastIndexOf('/'));
            const destPath = node.path || '';
            if (parent === destPath) return false;
            if (source.type === 'dir' && (destPath === source.path || destPath.indexOf(source.path + '/') === 0)) return false;
          }
          return true;
        },
        onDragStart(node, event) {
          if (!node.path) {
            event.preventDefault();
            return;
          }
          event.stopPropagation();
          treeDrag = {
            name: node.name || '',
            path: node.path || '',
            type: node.type || 'file',
            scope: node.scope || 'project',
            folder: node.folder || ''
          };
          event.dataTransfer.setData('text/plain', node.path);
          event.dataTransfer.effectAllowed = 'move';
        },
        onDragOver(node, event) {
          if (!this.canDrop(node)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const id = this.key(node);
          if (this.overKey !== id) this.$emit('hover', id);
        },
        onDragLeave(node, event) {
          if (event.currentTarget.contains(event.relatedTarget)) return;
          if (this.overKey === this.key(node)) this.$emit('hover', '');
        },
        onDrop(node, event) {
          event.preventDefault();
          event.stopPropagation();
          const source = treeDrag;
          this.dropped = true;
          this.$emit('hover', '');
          if (!source || !this.canDrop(node)) return;
          this.$emit('move', { source: source, dest: node });
        }
      },
      template: '<ul class="tree"><li v-for="node in nodes" :key="key(node)"><button type="button" class="tree-btn" :class="{file: node.type!==\'dir\', active: key(node)===selected, drop: node.type===\'dir\' && key(node)===overKey}" :draggable="!!node.path" @click="onClick(node)" @contextmenu="onMenu(node, $event)" @dragstart="onDragStart(node, $event)" @dragover="onDragOver(node, $event)" @dragleave="onDragLeave(node, $event)" @drop="onDrop(node, $event)"><span class="tree-chevron" @click="toggle(node, $event)">{{ node.type==="dir" ? (node.open ? "▾" : "▸") : "" }}</span><svg class="tree-ico" aria-hidden="true"><use :href="node.type===\'dir\' ? \'#i-folder\' : \'#i-file\'"></use></svg><span class="tree-name">{{ node.name }}</span></button><file-tree v-if="node.type===\'dir\' && node.open" :nodes="node.children" :selected="selected" :over-key="overKey" @open="$emit(\'open\', $event)" @menu="$emit(\'menu\', $event)" @move="$emit(\'move\', $event)" @hover="$emit(\'hover\', $event)"></file-tree></li></ul>'
    });
    app.mount('#app');
  }

  if (window.Vue) start();
  else {
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/vue@3/dist/vue.global.prod.js';
    script.onload = start;
    document.head.appendChild(script);
  }
})();
