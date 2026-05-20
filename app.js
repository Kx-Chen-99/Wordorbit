/*
  ============================================================================
  Wordorbit - 本地 Markdown 笔记
  ============================================================================
  
  📝 作者信息：
  - 项目名称：Wordorbit
  - 创建者：旖珺
  - 创建时间：2026-05-20
  
  🎉 彩蛋：
  - 致我最爱的潇，虽然你应该看不到这句话
  - 这是一篇写给你的情书，为你量身定做的哦，希望你能喜欢
  - 祝我的女孩
    - 岁岁无忧，日日欢喜
    - 工作顺利，前路坦荡
    - 财运滚滚，轻松暴富
  
  ============================================================================
*/

// ============================================
// Wordorbit - Local Markdown Note App with File System Access
// ============================================

class WordorbitApp {
    constructor() {
        this.notes = [];
        this.folders = [];
        this.currentNoteId = null;
        this.searchMode = false;
        this.tagFilterMode = false;
        this.currentTagFilters = [];
        this.directoryHandle = null;
        this.useFileSystem = false;
        this.sidebarCollapsed = false;
        this.previewCollapsed = false;
        this.saveTimer = null; // Auto-save debounce timer
        this.previewTimer = null; // Markdown preview debounce timer
        this.searchTimer = null; // Search debounce timer
        this.isLoading = false; // Loading state for folder connection
        this.currentFolderId = null; // Currently selected folder
        this.expandedFolders = new Set(); // Track expanded folders
        this.isDragging = false; // Track if a drag operation is active
        this.isDarkMode = false; // Theme state (light theme by default)
        
        // Virtual scroll properties
        this.itemHeight = 44; // Height of each tree item
        this.bufferSize = 5; // Number of items to render outside viewport
        this.flatTree = []; // Flattened tree for virtual scroll
        
        this.init();
    }

    init() {
        this.loadData();
        this.bindElements();
        this.bindEvents();
        this.initTheme();
        this.renderFileTree();
        this.updateFolderStatus();
        
        // Bind virtual scroll event
        if (this.fileTreeContainer) {
            this.fileTreeContainer.addEventListener('scroll', () => this.onVirtualScroll());
        }
        
        // If there are notes, open the first one
        if (this.notes.length > 0) {
            this.openNote(this.notes[0].id);
        }
    }
    
    initTheme() {
        const savedTheme = localStorage.getItem('wordorbit_theme');
        if (savedTheme === 'dark') {
            this.isDarkMode = true;
            document.body.classList.remove('light-theme');
            this.themeIcon.innerHTML = `
                <circle cx="12" cy="12" r="5"></circle>
                <line x1="12" y1="1" x2="12" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="23"></line>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                <line x1="1" y1="12" x2="3" y2="12"></line>
                <line x1="21" y1="12" x2="23" y2="12"></line>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
            `;
        } else {
            this.isDarkMode = false;
            document.body.classList.add('light-theme');
            this.themeIcon.innerHTML = `
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            `;
        }
    }

    // ============================================
    // File System Access
    // ============================================

    async selectDirectory() {
        try {
            this.directoryHandle = await window.showDirectoryPicker({
                mode: 'readwrite'
            });
            
            // Show loading state
            this.isLoading = true;
            this.updateFolderStatus();
            
            this.useFileSystem = true;
            localStorage.setItem('wordorbit_use_fs', 'true');
            await this.loadFromDirectory();
            
            // Hide loading state
            this.isLoading = false;
            this.updateFolderStatus();
            this.showToast('已连接到文件夹！');
        } catch (err) {
            // Hide loading state on error
            this.isLoading = false;
            this.updateFolderStatus();
            
            if (err.name !== 'AbortError') {
                console.error('Error selecting directory:', err);
                this.showToast('选择文件夹失败');
            }
        }
    }

    updateFolderStatus() {
        const statusEl = document.getElementById('folderStatus');
        if (!statusEl) return;
        
        if (this.isLoading) {
            statusEl.innerHTML = `
                <span class="loading-spinner"></span>
                <span class="loading-text">正在加载文件夹...</span>
            `;
            statusEl.classList.add('loading');
            statusEl.classList.remove('connected');
        } else if (this.useFileSystem && this.directoryHandle) {
            statusEl.textContent = `📁 已连接: ${this.directoryHandle.name}`;
            statusEl.classList.add('connected');
            statusEl.classList.remove('loading');
        } else {
            statusEl.textContent = '未连接文件夹';
            statusEl.classList.remove('connected', 'loading');
        }
    }

    async loadFromDirectory() {
        if (!this.directoryHandle) return;

        this.notes = [];
        this.folders = [];
        
        await this.scanDirectory(this.directoryHandle, null);
        
        // If no notes found, create sample data
        if (this.notes.length === 0) {
            await this.createSampleDataInFS();
        } else {
            this.saveData(); // Update localStorage cache
        }
        
        this.renderFileTree();
        
        if (this.notes.length > 0) {
            this.openNote(this.notes[0].id);
        }
    }

    async scanDirectory(dirHandle, parentFolderId) {
        try {
            for await (const [name, handle] of dirHandle.entries()) {
                if (handle.kind === 'file' && name.endsWith('.md')) {
                    try {
                        const file = await handle.getFile();
                        const content = await file.text();
                        
                        // Parse frontmatter for tags
                        let tags = [];
                        let noteContent = content;
                        
                        const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---\n?/);
                        if (frontmatterMatch) {
                            const frontmatter = frontmatterMatch[1];
                            const tagsMatch = frontmatter.match(/^tags:?\s*\[(.*?)\]/m);
                            if (tagsMatch) {
                                tags = tagsMatch[1].split(/,/).map(t => t.trim().replace(/['"]/g, '')).filter(t => t);
                            } else {
                                const tagsMatch2 = frontmatter.match(/^tags:?\s*\n((?:\s*-\s*.+\n?)*)/m);
                                if (tagsMatch2) {
                                    tags = tagsMatch2[1].split(/\n/).map(t => t.trim().replace(/^-\s*/, '')).filter(t => t);
                                }
                            }
                            noteContent = content.slice(frontmatterMatch[0].length);
                        }
                        
                        const note = {
                            id: this.generateId(),
                            title: name.replace('.md', ''),
                            content: noteContent,
                            tags: tags,
                            createdAt: file.lastModified ? new Date(file.lastModified).toISOString() : new Date().toISOString(),
                            updatedAt: file.lastModified ? new Date(file.lastModified).toISOString() : new Date().toISOString(),
                            folderId: parentFolderId,
                            fileHandle: handle
                        };
                        this.notes.push(note);
                    } catch (err) {
                        console.error(`Error reading file ${name}:`, err);
                    }
                } else if (handle.kind === 'directory') {
                    const folder = {
                        id: this.generateId(),
                        name: name,
                        parentId: parentFolderId,
                        dirHandle: handle
                    };
                    this.folders.push(folder);
                    await this.scanDirectory(handle, folder.id);
                }
            }
        } catch (err) {
            console.error('Error scanning directory:', err);
        }
    }

    async saveNoteToFile(note) {
        if (!this.directoryHandle || !this.useFileSystem) {
            return false;
        }

        try {
            let fileHandle;
            
            if (note.fileHandle) {
                fileHandle = note.fileHandle;
            } else {
                const dirHandle = note.folderId 
                    ? this.folders.find(f => f.id === note.folderId)?.dirHandle || this.directoryHandle
                    : this.directoryHandle;
                
                const fileName = `${note.title}.md`;
                fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
                note.fileHandle = fileHandle;
            }
            
            // Build content with frontmatter if there are tags
            let content = note.content;
            if (note.tags && note.tags.length > 0) {
                const frontmatter = `---
tags: [${note.tags.map(t => `"${t}"`).join(', ')}]
---

`;
                content = frontmatter + note.content;
            }
            
            const writable = await fileHandle.createWritable();
            await writable.write(content);
            await writable.close();
            
            note.updatedAt = new Date().toISOString();
            return true;
        } catch (err) {
            console.error('Error saving file:', err);
            this.showToast('保存文件失败');
            return false;
        }
    }

    async deleteNoteFile(note) {
        if (!this.directoryHandle || !this.useFileSystem || !note.fileHandle) {
            return false;
        }

        try {
            const dirHandle = note.folderId 
                ? this.folders.find(f => f.id === note.folderId)?.dirHandle || this.directoryHandle
                : this.directoryHandle;
            
            await dirHandle.removeEntry(`${note.title}.md`);
            return true;
        } catch (err) {
            console.error('Error deleting file:', err);
            return false;
        }
    }
    
    async moveNoteToFolder(note, oldFolderId, newFolderId) {
        if (!this.directoryHandle || !this.useFileSystem || !note.fileHandle) {
            return false;
        }

        try {
            // 1. 读取旧文件内容
            const oldFile = await note.fileHandle.getFile();
            const content = await oldFile.text();
            
            // 2. 获取旧文件夹句柄
            let oldDirHandle;
            if (oldFolderId) {
                oldDirHandle = this.folders.find(f => f.id === oldFolderId)?.dirHandle;
            }
            if (!oldDirHandle) oldDirHandle = this.directoryHandle;
            
            // 3. 获取新文件夹句柄
            let newDirHandle;
            if (newFolderId) {
                newDirHandle = this.folders.find(f => f.id === newFolderId)?.dirHandle;
            }
            if (!newDirHandle) newDirHandle = this.directoryHandle;
            
            // 4. 在新位置创建文件
            const fileName = `${note.title}.md`;
            const newFileHandle = await newDirHandle.getFileHandle(fileName, { create: true });
            const writable = await newFileHandle.createWritable();
            await writable.write(content);
            await writable.close();
            
            // 5. 删除旧位置的文件
            try {
                await oldDirHandle.removeEntry(fileName);
            } catch (deleteErr) {
                console.log('Could not delete old file, it may have been moved already', deleteErr);
            }
            
            // 6. 更新 note 的 fileHandle
            note.fileHandle = newFileHandle;
            note.updatedAt = new Date().toISOString();
            
            return true;
        } catch (err) {
            console.error('Error moving note:', err);
            this.showToast('移动文件失败');
            return false;
        }
    }
    
    async moveFolderToParent(folder, oldParentId, newParentId) {
        if (!this.directoryHandle || !this.useFileSystem) {
            return false;
        }
        
        try {
            // 1. 获取旧父目录句柄
            let oldParentHandle;
            if (oldParentId) {
                oldParentHandle = this.folders.find(f => f.id === oldParentId)?.dirHandle;
            }
            if (!oldParentHandle) oldParentHandle = this.directoryHandle;
            
            // 2. 获取新父目录句柄
            let newParentHandle;
            if (newParentId) {
                newParentHandle = this.folders.find(f => f.id === newParentId)?.dirHandle;
            }
            if (!newParentHandle) newParentHandle = this.directoryHandle;
            
            // 3. 在新位置创建文件夹
            const newFolderHandle = await newParentHandle.getDirectoryHandle(folder.name, { create: true });
            
            // 4. 递归移动所有子项
            await this.moveFolderContents(folder, newFolderHandle);
            
            // 5. 删除旧位置的文件夹
            if (folder.dirHandle) {
                try {
                    await oldParentHandle.removeEntry(folder.name, { recursive: true });
                } catch (deleteErr) {
                    console.log('Could not delete old folder, it may have been moved already', deleteErr);
                }
            }
            
            // 6. 更新 folder 的 dirHandle
            folder.dirHandle = newFolderHandle;
            
            return true;
        } catch (err) {
            console.error('Error moving folder:', err);
            this.showToast('移动文件夹失败');
            return false;
        }
    }
    
    async moveFolderContents(sourceFolder, targetDirHandle) {
        // 移动该文件夹下的所有笔记
        const folderNotes = this.notes.filter(n => n.folderId === sourceFolder.id);
        for (const note of folderNotes) {
            if (note.fileHandle) {
                try {
                    const oldFile = await note.fileHandle.getFile();
                    const content = await oldFile.text();
                    
                    const newFileHandle = await targetDirHandle.getFileHandle(`${note.title}.md`, { create: true });
                    const writable = await newFileHandle.createWritable();
                    await writable.write(content);
                    await writable.close();
                    
                    note.fileHandle = newFileHandle;
                } catch (err) {
                    console.error('Error moving note in folder:', err);
                }
            }
        }
        
        // 递归移动子文件夹
        const subFolders = this.folders.filter(f => f.parentId === sourceFolder.id);
        for (const subFolder of subFolders) {
            try {
                const newSubFolderHandle = await targetDirHandle.getDirectoryHandle(subFolder.name, { create: true });
                await this.moveFolderContents(subFolder, newSubFolderHandle);
                subFolder.dirHandle = newSubFolderHandle;
            } catch (err) {
                console.error('Error moving subfolder:', err);
            }
        }
    }
    
    async createSampleDataInFS() {
        const welcomeNote = {
            id: this.generateId(),
            title: '欢迎使用 Wordorbit',
            content: '# 欢迎使用 Wordorbit!\n\n这是一个轻量级的 Markdown 笔记应用，数据直接保存在你选择的本地文件夹中。\n\n## 主要功能\n\n- ✅ Markdown 实时预览\n- ✅ 双链笔记 (使用 [[笔记标题]])\n- ✅ 本地文件系统存储\n- ✅ 全文搜索\n\n## 快速开始\n\n1. 点击「选择文件夹」连接到你的本地文件夹\n2. 点击左侧「+」按钮创建新笔记\n3. 使用 [[笔记标题]] 创建双链链接\n\n## 双链链接示例\n\n尝试点击这里：[[另一篇笔记]]',
            tags: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            folderId: null
        };

        const anotherNote = {
            id: this.generateId(),
            title: '另一篇笔记',
            content: '# 另一篇笔记\n\n这是另一篇示例笔记，用来演示双链链接功能。\n\n返回：[[欢迎使用 Wordorbit]]',
            tags: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            folderId: null
        };

        this.notes = [welcomeNote, anotherNote];
        this.folders = [];
        
        // Save to files
        for (const note of this.notes) {
            await this.saveNoteToFile(note);
        }
        
        this.saveData();
    }

    // ============================================
    // Data Management
    // ============================================

    loadData() {
        this.useFileSystem = localStorage.getItem('wordorbit_use_fs') === 'true';
        this.directoryHandle = null; // File handles can't be persisted, need to re-select
        const stored = localStorage.getItem('wordorbit_data');
        if (stored) {
            const data = JSON.parse(stored);
            this.notes = data.notes || [];
            this.folders = data.folders || [];
        } else {
            // Initialize with sample data
            this.createSampleData();
        }
    }

    saveData() {
        // Save metadata to localStorage (file handles can't be saved)
        const dataToSave = {
            notes: this.notes.map(n => ({
                ...n,
                fileHandle: undefined
            })),
            folders: this.folders.map(f => ({
                ...f,
                dirHandle: undefined
            }))
        };
        localStorage.setItem('wordorbit_data', JSON.stringify(dataToSave));
    }

    createSampleData() {
        const welcomeNote = {
            id: this.generateId(),
            title: '欢迎使用 Wordorbit',
            content: '# 欢迎使用 Wordorbit!\n\n这是一个轻量级的 Markdown 笔记应用。\n\n## 📁 使用本地文件系统\n\n点击顶部的「选择文件夹」按钮，选择一个本地文件夹，笔记就会直接保存为 .md 文件！\n\n## 主要功能\n\n- ✅ Markdown 实时预览\n- ✅ 双链笔记 (使用 [[笔记标题]])\n- ✅ 本地文件系统存储\n- ✅ 全文搜索\n\n## 快速开始\n\n1. 点击「选择文件夹」连接到本地文件夹\n2. 点击左侧「+」按钮创建新笔记\n3. 使用 [[笔记标题]] 创建双链链接\n\n## 双链链接示例\n\n尝试点击这里：[[另一篇笔记]]',
            tags: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            folderId: null
        };

        const anotherNote = {
            id: this.generateId(),
            title: '另一篇笔记',
            content: '# 另一篇笔记\n\n这是另一篇示例笔记，用来演示双链链接功能。\n\n返回：[[欢迎使用 Wordorbit]]',
            tags: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            folderId: null
        };

        this.notes = [welcomeNote, anotherNote];
        this.folders = [];
        this.saveData();
    }

    generateId() {
        return 'note_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    // ============================================
    // Element Binding
    // ============================================

    bindElements() {
        // Editor
        this.editor = document.getElementById('editor');
        this.noteTitleInput = document.getElementById('noteTitleInput');
        this.previewContent = document.getElementById('previewContent');
        
        // Panels
        this.sidebar = document.getElementById('sidebar');
        this.previewPane = document.getElementById('previewPane');
        this.editorPane = document.getElementById('editorPane');
        
        // Resizers
        this.resizerLeft = document.getElementById('resizerLeft');
        this.resizerRight = document.getElementById('resizerRight');
        
        // Search
        this.searchToggleBtn = document.getElementById('searchToggleBtn');
        this.searchBox = document.getElementById('searchBox');
        this.searchCloseBtn = document.getElementById('searchCloseBtn');
        this.searchInput = document.getElementById('searchInput');
        this.sidebarHeaderRow = document.querySelector('.sidebar-header-row');
        
        // Tags panel
        this.tagToggleBtn = document.getElementById('tagToggleBtn');
        this.tagsPanel = document.getElementById('tagsPanel');
        this.tagsCloseBtn = document.getElementById('tagsCloseBtn');
        this.tagsPanelContent = document.getElementById('tagsPanelContent');
        
        // Toggle buttons
        this.toggleLeftBtn = document.getElementById('toggleLeftBtn');
        this.toggleRightBtn = document.getElementById('toggleRightBtn');
        
        // Actions
        this.newNoteBtn = document.getElementById('newNoteBtn');
        this.newFolderBtn = document.getElementById('newFolderBtn');
        this.saveBtn = document.getElementById('saveBtn');
        this.deleteBtn = document.getElementById('deleteBtn');
        this.themeToggleBtn = document.getElementById('themeToggleBtn');
        this.themeIcon = document.getElementById('themeIcon');
        this.helpBtn = document.getElementById('helpBtn');
        this.fileTree = document.getElementById('fileTree');
        this.fileTreeContainer = document.getElementById('fileTree'); // file-tree itself is scrollable
        this.tagInput = document.getElementById('tagInput');
        this.tagsList = document.getElementById('tagsList');
        
        // Delete modal
        this.deleteModal = document.getElementById('deleteModal');
        this.deleteModalClose = document.getElementById('deleteModalClose');
        this.deleteCancelBtn = document.getElementById('deleteCancelBtn');
        this.deleteConfirmBtn = document.getElementById('deleteConfirmBtn');
        
        // Input modal
        this.inputModal = document.getElementById('inputModal');
        this.inputModalTitle = document.getElementById('inputModalTitle');
        this.inputModalInput = document.getElementById('inputModalInput');
        this.inputModalClose = document.getElementById('inputModalClose');
        this.inputModalCancelBtn = document.getElementById('inputModalCancelBtn');
        this.inputModalConfirmBtn = document.getElementById('inputModalConfirmBtn');
        
        this.inputModalCallback = null;
    }

    // ============================================
    // Event Binding
    // ============================================

    bindEvents() {
        // Editor
        this.editor.addEventListener('input', () => this.onEditorInput());
        this.noteTitleInput.addEventListener('input', () => this.onTitleInput());
        
        // Tags
        this.tagInput.addEventListener('keydown', (e) => this.onTagInputKeydown(e));
        this.tagsList.addEventListener('click', (e) => this.onTagsListClick(e));
        
        // Toggle buttons
        this.toggleLeftBtn.addEventListener('click', () => this.toggleSidebar());
        this.toggleRightBtn.addEventListener('click', () => this.togglePreview());
        
        // Buttons
        this.newNoteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.createNewNote();
        });
        this.newFolderBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.createNewFolder();
        });
        this.saveBtn.addEventListener('click', () => this.saveCurrentNote());
        this.deleteBtn.addEventListener('click', () => this.showDeleteModal());
        this.themeToggleBtn.addEventListener('click', () => this.toggleTheme());
        this.helpBtn.addEventListener('click', () => this.showHelp());
        
        // Delete modal
        this.deleteModalClose.addEventListener('click', () => this.closeDeleteModal());
        this.deleteCancelBtn.addEventListener('click', () => this.closeDeleteModal());
        this.deleteConfirmBtn.addEventListener('click', () => this.confirmDeleteNote());
        
        // Close modal when clicking outside
        this.deleteModal.addEventListener('click', (e) => {
            if (e.target === this.deleteModal) {
                this.closeDeleteModal();
            }
        });
        
        // Input modal
        this.inputModalClose.addEventListener('click', () => this.closeInputModal());
        this.inputModalCancelBtn.addEventListener('click', () => this.closeInputModal());
        this.inputModalConfirmBtn.addEventListener('click', () => this.confirmInputModal());
        
        // Close input modal when clicking outside
        this.inputModal.addEventListener('click', (e) => {
            if (e.target === this.inputModal) {
                this.closeInputModal();
            }
        });
        
        // Search
        this.searchToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleSearch();
        });
        this.searchCloseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeSearch();
        });
        this.searchInput.addEventListener('input', (e) => this.onSearch(e.target.value));
        
        // Tags panel
        this.tagToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleTagsPanel();
        });
        this.tagsCloseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeTagsPanel();
        });
        
        // Resizers
        this.setupResizer(this.resizerLeft, 'left');
        this.setupResizer(this.resizerRight, 'right');
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => this.handleKeyboard(e));
        
        // Click outside to close context menu
        document.addEventListener('click', () => this.closeContextMenu());
        
        // File tree click handler
        this.fileTree.addEventListener('click', (e) => this.handleFileTreeClick(e));
        
        // Drag and drop handlers
        this.fileTree.addEventListener('dragstart', (e) => this.handleDragStart(e));
        this.fileTree.addEventListener('dragover', (e) => this.handleDragOver(e));
        this.fileTree.addEventListener('dragleave', (e) => this.handleDragLeave(e));
        this.fileTree.addEventListener('drop', (e) => this.handleDrop(e));
        this.fileTree.addEventListener('dragend', () => this.handleDragEnd());
    }
    
    toggleSearch() {
        const isHidden = this.searchBox.style.display === 'none';
        if (isHidden) {
            this.searchBox.style.display = 'flex';
            this.sidebarHeaderRow.style.display = 'none';
            this.searchInput.focus();
        } else {
            this.closeSearch();
        }
    }

    closeSearch() {
        this.searchBox.style.display = 'none';
        this.sidebarHeaderRow.style.display = 'flex';
        this.searchInput.value = '';
        this.searchMode = false;
        this.renderFileTree();
    }

    toggleTagsPanel() {
        const isHidden = this.tagsPanel.style.display === 'none';
        if (isHidden) {
            // First close search if it's open
            if (this.searchBox.style.display !== 'none') {
                this.closeSearch();
            }
            this.tagsPanel.style.display = 'flex';
            this.sidebarHeaderRow.style.display = 'none';
            this.renderTagsPanel();
        } else {
            this.closeTagsPanel();
        }
    }

    closeTagsPanel() {
        this.tagsPanel.style.display = 'none';
        this.sidebarHeaderRow.style.display = 'flex';
        // Clear tag filter when closing panel
        this.tagFilterMode = false;
        this.currentTagFilters = [];
        this.renderFileTree();
        this.renderTagsPanel(); // Also refresh the tags panel to clear active states
    }
    
    handleFileTreeClick(e) {
        e.stopPropagation();
        
        // If clicking on tag - check first to prevent opening note
        const tagItem = e.target.closest('.tree-item-tag');
        if (tagItem) {
            const tagName = tagItem.dataset.tag;
            if (tagName) {
                this.filterByTag(tagName);
            }
            return;
        }
        
        // If clicking on close button of a filter tag
        if (e.target.classList.contains('tag-filter-tag-close')) {
            const tagName = e.target.dataset.tag;
            if (tagName) {
                this.removeTagFilter(tagName);
            }
            return;
        }
        
        // Check if clicking on a folder
        const folderHeader = e.target.closest('.folder-header');
        if (folderHeader) {
            const folderId = folderHeader.dataset.folderId;
            if (folderId) {
                this.toggleFolder(folderId);
            }
            return;
        }
        
        // Check if clicking on a note
        const noteItem = e.target.closest('.tree-item[data-note-id]');
        if (noteItem) {
            const noteId = noteItem.dataset.noteId;
            if (noteId) {
                this.openNote(noteId);
            }
            return;
        }
        
        // If clicking on clear tag filter button
        if (e.target.classList.contains('tag-filter-clear')) {
            this.tagFilterMode = false;
            this.currentTagFilters = [];
            this.renderFileTree();
        }
    }
    
    toggleFolder(folderId) {
        // Clear note selection when selecting a folder
        this.currentNoteId = null;
        
        // Always set this folder as selected (highlight)
        this.currentFolderId = folderId;
        
        // Toggle expansion state
        if (this.expandedFolders.has(folderId)) {
            this.expandedFolders.delete(folderId);
        } else {
            this.expandedFolders.add(folderId);
        }
        
        this.renderFileTree();
    }

    getAllTags() {
        const tagSet = new Set();
        this.notes.forEach(note => {
            if (note.tags && note.tags.length > 0) {
                note.tags.forEach(tag => tagSet.add(tag));
            }
        });
        return Array.from(tagSet).sort();
    }

    renderTagsPanel() {
        const allTags = this.getAllTags();
        
        if (allTags.length === 0) {
            this.tagsPanelContent.innerHTML = `
                <div style="padding: 10px; color: var(--text-muted); font-size: 13px;">
                    暂无标签
                </div>
            `;
            return;
        }
        
        this.tagsPanelContent.innerHTML = allTags.map(tag => {
            const isActive = this.tagFilterMode && this.currentTagFilters.includes(tag);
            return `
                <span class="tags-panel-tag ${isActive ? 'active' : ''}" data-tag="${this.escapeHtml(tag)}">
                    ${this.escapeHtml(tag)}
                </span>
            `;
        }).join('');
        
        // Bind click events
        this.tagsPanelContent.querySelectorAll('.tags-panel-tag').forEach(tagEl => {
            tagEl.addEventListener('click', (e) => {
                const tag = tagEl.dataset.tag;
                this.filterByTag(tag);
                this.renderTagsPanel(); // Refresh to show active state
            });
        });
    }
    
    setupResizer(resizer, type) {
        let isResizing = false;
        
        const startResize = (e) => {
            isResizing = true;
            document.addEventListener('mousemove', doResize);
            document.addEventListener('mouseup', stopResize);
            e.preventDefault();
        };
        
        const doResize = (e) => {
            if (!isResizing) return;
            
            if (type === 'left') {
                const newWidth = e.clientX;
                if (newWidth >= 150 && newWidth <= 500) {
                    this.sidebar.style.width = newWidth + 'px';
                }
            } else if (type === 'right') {
                const container = document.querySelector('.main-content');
                const newWidth = container.clientWidth - e.clientX;
                if (newWidth >= 250 && newWidth <= 600) {
                    this.previewPane.style.flex = '0 0 ' + newWidth + 'px';
                }
            }
        };
        
        const stopResize = () => {
            isResizing = false;
            document.removeEventListener('mousemove', doResize);
            document.removeEventListener('mouseup', stopResize);
        };
        
        resizer.addEventListener('mousedown', startResize);
    }
    
    // ============================================
    // Panel Toggle Functions
    // ============================================
    
    toggleSidebar() {
        this.sidebarCollapsed = !this.sidebarCollapsed;
        
        if (this.sidebarCollapsed) {
            this.sidebar.classList.add('collapsed');
            this.toggleLeftBtn.classList.add('collapsed');
            this.toggleLeftBtn.title = '展开文件夹栏';
        } else {
            this.sidebar.classList.remove('collapsed');
            this.toggleLeftBtn.classList.remove('collapsed');
            this.toggleLeftBtn.title = '收起文件夹栏';
        }
    }
    
    togglePreview() {
        this.previewCollapsed = !this.previewCollapsed;
        
        if (this.previewCollapsed) {
            this.previewPane.classList.add('collapsed');
            this.toggleRightBtn.classList.add('collapsed');
            this.toggleRightBtn.title = '展开预览栏';
        } else {
            this.previewPane.classList.remove('collapsed');
            this.toggleRightBtn.classList.remove('collapsed');
            this.toggleRightBtn.title = '收起预览栏';
        }
    }

    toggleTheme() {
        this.isDarkMode = !this.isDarkMode;
        
        if (this.isDarkMode) {
            document.body.classList.remove('light-theme');
            this.themeIcon.innerHTML = `
                <circle cx="12" cy="12" r="5"></circle>
                <line x1="12" y1="1" x2="12" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="23"></line>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                <line x1="1" y1="12" x2="3" y2="12"></line>
                <line x1="21" y1="12" x2="23" y2="12"></line>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
            `;
        } else {
            document.body.classList.add('light-theme');
            this.themeIcon.innerHTML = `
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            `;
        }
        
        // Save theme preference
        localStorage.setItem('wordorbit_theme', this.isDarkMode ? 'dark' : 'light');
    }

    showHelp() {
        // Clear current selection
        this.currentNoteId = null;
        this.currentFolderId = null;
        
        const helpContent = `# Markdown 基础语法指南

## 标题

使用 \`#\` 创建标题，1-6个 \`#\` 分别对应1-6级标题：

\`\`\`markdown
# 一级标题
## 二级标题
### 三级标题
#### 四级标题
##### 五级标题
###### 六级标题
\`\`\`

## 文本样式

**粗体文本** 或 __粗体文本__

*斜体文本* 或 _斜体文本_

~~删除线文本~~

## 列表

### 无序列表

- 第一项
- 第二项
- 第三项

### 有序列表

1. 第一项
2. 第二项
3. 第三项

## 链接

[链接文本](https://www.baidu.com)

## 图片

![图片描述](https://www.baidu.com/img/PCtm_d9c8750bed0b3c7d089fa7d55720d6cf.png)

## 代码

行内代码：\`代码内容\`

代码块：

\`\`\`javascript
function hello() {
    console.log('Hello World!');
}
\`\`\`

## 引用

> 这是一段引用文本
> 可以有多行

## 表格

| 列1 | 列2 | 列3 |
|------|------|------|
| A1 | B1 | C1 |
| A2 | B2 | C2 |

## 水平线

---

## 任务列表

- [x] 已完成的任务
- [ ] 未完成的任务
- [ ] 另一个未完成的任务

## 双链笔记

在 Wordorbit 中，你可以使用双括号创建内部链接：

[[另一篇笔记]]

这样会自动链接到你的另一篇笔记！
`;
        
        // Set help content to editor
        this.noteTitleInput.value = '📖 Markdown 帮助文档';
        this.editor.value = helpContent;
        this.renderPreview();
        
        // Render file tree (clear selection)
        this.renderFileTree();
        
        // Ensure preview is visible
        if (this.previewCollapsed) {
            this.togglePreview();
        }
    }

    // ============================================
    // Note Management
    // ============================================

    async createNewNote() {
        const note = {
            id: this.generateId(),
            title: '未命名笔记',
            content: '',
            tags: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            folderId: this.currentFolderId
        };
        
        this.notes.unshift(note);
        
        if (this.useFileSystem && this.directoryHandle) {
            console.log('Creating new note in file system:', note.title);
            const saved = await this.saveNoteToFile(note);
            if (saved) {
                this.showToast('笔记已保存到本地文件夹');
            }
        }
        
        this.saveData();
        this.renderFileTree();
        this.openNote(note.id);
        this.noteTitleInput.focus();
        this.noteTitleInput.select();
    }

    openNote(noteId) {
        const note = this.notes.find(n => n.id === noteId);
        if (!note) return;
        
        // Clear auto-save timer when switching notes
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        
        // If note has a folder, keep that folder selected
        if (note.folderId) {
            this.currentFolderId = note.folderId;
            this.expandedFolders.add(note.folderId);
        } else {
            this.currentFolderId = null;
        }
        
        this.currentNoteId = noteId;
        this.noteTitleInput.value = note.title;
        this.editor.value = note.content;
        this.renderPreview();
        this.renderFileTree();
        this.renderTags();
    }

    async saveCurrentNote() {
        if (!this.currentNoteId) return;
        
        // Clear auto-save timer when manually saving
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        
        const note = this.notes.find(n => n.id === this.currentNoteId);
        if (!note) return;
        
        const oldTitle = note.title;
        note.title = this.noteTitleInput.value || '未命名笔记';
        note.content = this.editor.value;
        note.updatedAt = new Date().toISOString();
        
        if (this.useFileSystem && this.directoryHandle) {
            // If title changed, delete old file and create new one
            if (oldTitle !== note.title && note.fileHandle) {
                await this.deleteNoteFile({ ...note, title: oldTitle });
                note.fileHandle = null;
            }
            await this.saveNoteToFile(note);
        }
        
        this.saveData();
        this.renderFileTree();
        this.showToast('已保存');
    }

    showDeleteModal() {
        if (!this.currentNoteId) return;
        
        this.deleteModal.classList.add('show');
    }
    
    closeDeleteModal() {
        this.deleteModal.classList.remove('show');
    }
    
    showInputModal(title, placeholder, callback) {
        this.inputModalTitle.textContent = title || '输入';
        this.inputModalInput.placeholder = placeholder || '请输入...';
        this.inputModalInput.value = '';
        this.inputModalCallback = callback;
        this.inputModal.classList.add('show');
        this.inputModalInput.focus();
    }
    
    closeInputModal() {
        this.inputModal.classList.remove('show');
        this.inputModalCallback = null;
    }
    
    confirmInputModal() {
        const value = this.inputModalInput.value.trim();
        if (this.inputModalCallback) {
            this.inputModalCallback(value);
        }
        this.closeInputModal();
    }
    
    async confirmDeleteNote() {
        if (!this.currentNoteId) return;
        
        const note = this.notes.find(n => n.id === this.currentNoteId);
        
        if (this.useFileSystem && this.directoryHandle && note) {
            await this.deleteNoteFile(note);
        }
        
        this.notes = this.notes.filter(n => n.id !== this.currentNoteId);
        this.saveData();
        this.currentNoteId = null;
        this.noteTitleInput.value = '';
        this.editor.value = '';
        this.renderPreview();
        this.renderFileTree();
        
        this.closeDeleteModal();
        
        // Open first note if available
        if (this.notes.length > 0) {
            this.openNote(this.notes[0].id);
        }
    }

    // ============================================
    // Folder Management
    // ============================================

    async createNewFolder() {
        this.showInputModal('新建文件夹', '输入文件夹名称...', async (name) => {
            if (!name) return;
            
            const folder = {
                id: this.generateId(),
                name: name,
                parentId: this.currentFolderId,
                dirHandle: null
            };
            
            if (this.useFileSystem && this.directoryHandle) {
                try {
                    console.log('Creating new folder in file system:', name);
                    let baseDir = this.directoryHandle;
                    if (this.currentFolderId) {
                        const parentFolder = this.folders.find(f => f.id === this.currentFolderId);
                        if (parentFolder && parentFolder.dirHandle) {
                            baseDir = parentFolder.dirHandle;
                        }
                    }
                    folder.dirHandle = await baseDir.getDirectoryHandle(name, { create: true });
                    this.showToast('文件夹已创建到本地');
                } catch (err) {
                    console.error('Error creating folder:', err);
                    this.showToast('创建文件夹失败');
                    return;
                }
            }
            
            this.folders.unshift(folder);
            this.saveData();
            this.renderFileTree();
        });
    }

    // ============================================
    // Editor & Preview
    // ============================================

    onEditorInput() {
        this.renderPreviewDebounced();
        this.scheduleAutoSave();
    }

    onTitleInput() {
        this.scheduleAutoSave();
    }

    // ============================================
    // Tags
    // ============================================

    onTagInputKeydown(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            const tag = this.tagInput.value.trim();
            if (tag && this.currentNoteId) {
                const note = this.notes.find(n => n.id === this.currentNoteId);
                if (note && !note.tags.includes(tag)) {
                    note.tags.push(tag);
                    this.renderTags();
                    this.saveData();
                    if (this.useFileSystem && this.directoryHandle) {
                        this.saveNoteToFile(note);
                    }
                }
            }
            this.tagInput.value = '';
        }
    }

    onTagsListClick(e) {
        const removeBtn = e.target.closest('.tag-item-remove');
        if (removeBtn) {
            const tagItem = removeBtn.closest('.tag-item');
            if (tagItem && this.currentNoteId) {
                const tag = tagItem.dataset.tag;
                const note = this.notes.find(n => n.id === this.currentNoteId);
                if (note) {
                    note.tags = note.tags.filter(t => t !== tag);
                    this.renderTags();
                    this.saveData();
                    if (this.useFileSystem && this.directoryHandle) {
                        this.saveNoteToFile(note);
                    }
                }
            }
        }
    }

    renderTags() {
        if (!this.currentNoteId) {
            this.tagsList.innerHTML = '';
            return;
        }

        const note = this.notes.find(n => n.id === this.currentNoteId);
        if (!note) {
            this.tagsList.innerHTML = '';
            return;
        }

        if (!note.tags || note.tags.length === 0) {
            this.tagsList.innerHTML = '';
        } else {
            this.tagsList.innerHTML = note.tags.map(tag => `
                <span class="tag-item" data-tag="${this.escapeHtml(tag)}">
                    <span>${this.escapeHtml(tag)}</span>
                    <span class="tag-item-remove">&times;</span>
                </span>
            `).join('');
        }

        // Update tags panel if it's open
        if (this.tagsPanel && this.tagsPanel.style.display !== 'none') {
            this.renderTagsPanel();
        }
    }

    scheduleAutoSave() {
        // Clear previous timer
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
        }
        
        // Schedule new save after 5 seconds of inactivity
        this.saveTimer = setTimeout(() => {
            this.saveCurrentNote();
        }, 5000);
    }

    renderPreview() {
        const content = this.editor.value;
        
        if (!content.trim() && !this.currentNoteId) {
            this.previewContent.innerHTML = `
                <div class="empty-state">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                        <line x1="16" y1="13" x2="8" y2="13"></line>
                        <line x1="16" y1="17" x2="8" y2="17"></line>
                        <polyline points="10 9 9 9 8 9"></polyline>
                    </svg>
                    <p>选择或创建一个笔记开始</p>
                </div>
            `;
            return;
        }
        
        // Process wiki links first
        let processedContent = this.processWikiLinks(content);
        
        // Render Markdown
        if (typeof marked !== 'undefined') {
            this.previewContent.innerHTML = marked.parse(processedContent);
        } else {
            this.previewContent.innerHTML = '<pre>' + this.escapeHtml(processedContent) + '</pre>';
        }
        
        // Bind wiki link clicks
        this.bindWikiLinks();
    }

    renderPreviewDebounced() {
        // Clear previous timer
        if (this.previewTimer) {
            clearTimeout(this.previewTimer);
        }
        
        // Schedule new render after 150ms of inactivity
        this.previewTimer = setTimeout(() => {
            this.renderPreview();
        }, 150);
    }

    processWikiLinks(content) {
        // Replace [[Note Title]] with wiki-link spans
        return content.replace(/\[\[([^\]]+)\]\]/g, (match, title) => {
            const note = this.notes.find(n => n.title === title);
            if (note) {
                return `<span class="wiki-link" data-note-id="${note.id}">${title}</span>`;
            }
            return `<span class="wiki-link" data-note-title="${title}">${title}</span>`;
        });
    }

    bindWikiLinks() {
        const links = this.previewContent.querySelectorAll('.wiki-link');
        links.forEach(link => {
            link.addEventListener('click', async (e) => {
                const noteId = e.target.dataset.noteId;
                const noteTitle = e.target.dataset.noteTitle;
                
                if (noteId) {
                    this.openNote(noteId);
                } else if (noteTitle) {
                    // Create new note with this title
                    const newNote = {
                        id: this.generateId(),
                        title: noteTitle,
                        content: '',
                        tags: [],
                        createdAt: new Date().toISOString(),
                        updatedAt: new Date().toISOString(),
                        folderId: this.currentFolderId
                    };
                    this.notes.unshift(newNote);
                    
                    if (this.useFileSystem) {
                        await this.saveNoteToFile(newNote);
                    }
                    
                    this.saveData();
                    this.renderFileTree();
                    this.openNote(newNote.id);
                }
            });
        });
    }

    // ============================================
    // File Tree
    // ============================================

    renderFileTree() {
        if (this.searchMode) return;
        
        // Use virtual scroll for better performance
        this.renderVirtualTree();
    }

    renderFolder(folder) {
        const folderNotes = this.notes.filter(n => n.folderId === folder.id).sort((a, b) => 
            a.title.localeCompare(b.title, 'zh-CN')
        );
        const subFolders = this.folders.filter(f => f.parentId === folder.id).sort((a, b) => 
            a.name.localeCompare(b.name, 'zh-CN')
        );
        const isExpanded = this.expandedFolders.has(folder.id);
        const isSelected = this.currentFolderId === folder.id;
        
        let contentHtml = '';
        
        subFolders.forEach(subFolder => {
            contentHtml += this.renderFolder(subFolder);
        });
        
        folderNotes.forEach(note => {
            contentHtml += this.renderNoteItem(note);
        });
        
        return `
            <div class="folder" draggable="true" data-folder-id="${folder.id}">
                <div class="folder-header" data-folder-id="${folder.id}">
                    <span class="folder-toggle ${isExpanded ? 'open' : ''}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 18 15 12 9 6"></polyline>
                        </svg>
                    </span>
                    <div class="tree-item ${isSelected ? 'active' : ''}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                        </svg>
                        <span>${this.escapeHtml(folder.name)}</span>
                    </div>
                </div>
                <div class="folder-content ${isExpanded ? 'open' : ''}">
                    ${contentHtml}
                </div>
            </div>
        `;
    }

    renderNoteItem(note) {
        const isActive = note.id === this.currentNoteId;
        const icon = this.getFileIcon(note.title);
        
        let tagsHtml = '';
        if (note.tags && note.tags.length > 0) {
            tagsHtml = note.tags.map(tag => `
                <span class="tree-item-tag" data-tag="${this.escapeHtml(tag)}">${this.escapeHtml(tag)}</span>
            `).join('');
        }
        
        return `
            <div class="tree-item ${isActive ? 'active' : ''}" data-note-id="${note.id}" draggable="true">
                ${icon}
                <span>${this.escapeHtml(note.title)}</span>
                ${tagsHtml}
            </div>
        `;
    }

    getFileIcon(title) {
        return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
        </svg>`;
    }

    // ============================================
    // Search
    // ============================================

    onSearch(query) {
        query = query.trim().toLowerCase();
        
        // Clear previous search timer
        if (this.searchTimer) {
            clearTimeout(this.searchTimer);
        }
        
        if (!query) {
            this.searchMode = false;
            this.renderFileTree();
            return;
        }
        
        // Debounce search for better performance
        this.searchTimer = setTimeout(() => {
            this.searchMode = true;
            const results = this.searchNotes(query);
            this.renderSearchResults(results, query);
        }, 200);
    }

    searchNotes(query) {
        return this.notes.filter(note => {
            const titleMatch = note.title.toLowerCase().includes(query);
            const contentMatch = note.content.toLowerCase().includes(query);
            const tagMatch = note.tags && note.tags.some(tag => 
                tag.toLowerCase().includes(query)
            );
            return titleMatch || contentMatch || tagMatch;
        });
    }

    renderSearchResults(results, query) {
        if (results.length === 0) {
            this.fileTree.innerHTML = `
                <div class="file-tree-inner">
                    <div style="padding: 20px; text-align: center; color: var(--text-muted);">
                        <p>没有找到匹配的笔记</p>
                    </div>
                </div>
            `;
            return;
        }
        
        let html = '<div class="search-results">';
        results.forEach(note => {
            const preview = this.getSearchPreview(note.content, query);
            html += `
                <div class="search-result-item" data-note-id="${note.id}">
                    <div class="search-result-title">${this.highlightText(note.title, query)}</div>
                    <div class="search-result-preview">${this.highlightText(preview, query)}</div>
                </div>
            `;
        });
        html += '</div>';
        
        this.fileTree.innerHTML = `<div class="file-tree-inner">${html}</div>`;
        
        // Bind click events
        this.fileTree.querySelectorAll('.search-result-item').forEach(item => {
            item.addEventListener('click', () => {
                const noteId = item.dataset.noteId;
                this.searchInput.value = '';
                this.searchMode = false;
                this.openNote(noteId);
            });
        });
    }

    getSearchPreview(content, query) {
        const index = content.toLowerCase().indexOf(query);
        if (index === -1) {
            return content.substring(0, 100);
        }
        const start = Math.max(0, index - 50);
        const end = Math.min(content.length, index + query.length + 50);
        let preview = content.substring(start, end);
        if (start > 0) preview = '...' + preview;
        if (end < content.length) preview = preview + '...';
        return preview;
    }

    highlightText(text, query) {
        if (!query) return this.escapeHtml(text);
        const regex = new RegExp(`(${this.escapeRegex(query)})`, 'gi');
        return this.escapeHtml(text).replace(regex, '<span class="highlight">$1</span>');
    }

    // ============================================
    // Keyboard Shortcuts
    // ============================================

    handleKeyboard(e) {
        // Ctrl/Cmd + S to save
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            this.saveCurrentNote();
        }
        
        // Ctrl/Cmd + N to create new note
        if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
            e.preventDefault();
            this.createNewNote();
        }
        
        // Escape to clear search or tag filter
        if (e.key === 'Escape') {
            this.closeSearch();
            this.closeTagsPanel();
            this.tagFilterMode = false;
            this.currentTagFilter = null;
            this.renderFileTree();
        }
    }

    // ============================================
    // Tag Filtering
    // ============================================

    filterByTag(tag) {
        this.tagFilterMode = true;
        this.searchMode = false;
        this.searchInput.value = '';
        
        // Toggle tag in filter list
        if (this.currentTagFilters.includes(tag)) {
            // Remove tag if already in filter
            this.currentTagFilters = this.currentTagFilters.filter(t => t !== tag);
        } else {
            // Add tag to filter
            this.currentTagFilters.push(tag);
        }
        
        // If no tags left, exit filter mode
        if (this.currentTagFilters.length === 0) {
            this.tagFilterMode = false;
        }
        
        this.renderFileTree();
    }

    clearTagFilter() {
        this.tagFilterMode = false;
        this.currentTagFilters = [];
        this.renderFileTree();
    }
    
    removeTagFilter(tag) {
        this.currentTagFilters = this.currentTagFilters.filter(t => t !== tag);
        
        // If no tags left, exit filter mode
        if (this.currentTagFilters.length === 0) {
            this.tagFilterMode = false;
        }
        
        this.renderFileTree();
        this.renderTagsPanel(); // Also refresh the tags panel to update active state
    }

    // ============================================
    // Utilities
    // ============================================

    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    escapeRegex(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    showToast(message) {
        // Create toast element
        const toast = document.createElement('div');
        toast.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            background: var(--bg-tertiary);
            color: var(--text-primary);
            padding: 12px 20px;
            border-radius: 8px;
            border: 1px solid var(--border);
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 9999;
            animation: slideIn 0.3s ease;
        `;
        toast.textContent = message;
        
        document.body.appendChild(toast);
        
        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 2000);
    }

    closeContextMenu() {
        const existing = document.querySelector('.context-menu');
        if (existing) existing.remove();
    }

    // ============================================
    // Drag and Drop
    // ============================================

    handleDragStart(e) {
        // Prevent dragging if clicking on toggle button
        if (e.target.closest('.folder-toggle')) {
            e.preventDefault();
            return;
        }
        
        const noteItem = e.target.closest('.tree-item[data-note-id]');
        const folderItem = e.target.closest('.folder[draggable="true"]');
        
        if (noteItem) {
            const noteId = noteItem.dataset.noteId;
            e.dataTransfer.setData('noteId', noteId);
            e.dataTransfer.effectAllowed = 'move';
            noteItem.classList.add('dragging');
            this.isDragging = true;
        } else if (folderItem) {
            const folderId = folderItem.dataset.folderId;
            e.dataTransfer.setData('folderId', folderId);
            e.dataTransfer.effectAllowed = 'move';
            folderItem.classList.add('dragging');
            this.isDragging = true;
        }
    }

    handleDragOver(e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        
        const folderHeader = e.target.closest('.folder-header');
        const noteItem = e.target.closest('.tree-item[data-note-id]');
        
        if (folderHeader) {
            folderHeader.classList.add('drag-over');
        } else if (noteItem) {
            noteItem.classList.add('drag-over');
        }
    }

    handleDragLeave(e) {
        const folderHeader = e.target.closest('.folder-header');
        const noteItem = e.target.closest('.tree-item[data-note-id]');
        
        if (folderHeader) {
            folderHeader.classList.remove('drag-over');
        } else if (noteItem) {
            noteItem.classList.remove('drag-over');
        }
    }

    async handleDrop(e) {
        e.preventDefault();
        
        // First, clean up drag visual feedback
        document.querySelectorAll('.tree-item.dragging, .folder.dragging').forEach(el => el.classList.remove('dragging'));
        document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        
        const noteId = e.dataTransfer.getData('noteId');
        const folderId = e.dataTransfer.getData('folderId');
        
        const folderHeader = e.target.closest('.folder-header');
        const noteItem = e.target.closest('.tree-item[data-note-id]');
        
        let newFolderId = null;
        
        if (folderHeader) {
            newFolderId = folderHeader.dataset.folderId;
        } else if (noteItem) {
            const targetNote = this.notes.find(n => n.id === noteItem.dataset.noteId);
            if (targetNote) {
                newFolderId = targetNote.folderId;
            }
        }
        
        // End drag state before rendering
        this.isDragging = false;
        
        // Handle file drag
        if (noteId) {
            const note = this.notes.find(n => n.id === noteId);
            if (note && note.folderId !== newFolderId) {
                const oldFolderId = note.folderId;
                note.folderId = newFolderId;
                this.saveData();
                
                if (this.useFileSystem && this.directoryHandle) {
                    await this.moveNoteToFolder(note, oldFolderId, newFolderId);
                }
                
                this.renderFileTree();
                this.showToast('文件已移动');
            }
        }
        
        // Handle folder drag
        if (folderId) {
            const folder = this.folders.find(f => f.id === folderId);
            if (folder) {
                // Prevent dragging folder into itself or its children
                if (!this.isDescendant(folderId, newFolderId) && folder.parentId !== newFolderId) {
                    const oldParentId = folder.parentId;
                    folder.parentId = newFolderId;
                    this.saveData();
                    
                    if (this.useFileSystem && this.directoryHandle) {
                        await this.moveFolderToParent(folder, oldParentId, newFolderId);
                    }
                    
                    this.renderFileTree();
                    this.showToast('文件夹已移动');
                }
            }
        }
    }
    
    handleDragEnd() {
        this.isDragging = false;
    }
    
    // Check if folderId2 is a descendant of folderId1
    isDescendant(folderId1, folderId2) {
        if (!folderId2) return false;
        if (folderId1 === folderId2) return true;
        
        const folder = this.folders.find(f => f.id === folderId2);
        if (!folder || !folder.parentId) return false;
        
        return this.isDescendant(folderId1, folder.parentId);
    }

    // ============================================
    // Virtual Scroll Optimization
    // ============================================
    
    // Build flattened tree structure for virtual scroll
    buildFlatTree() {
        this.flatTree = [];
        
        // Handle tag filter mode
        if (this.tagFilterMode && this.currentTagFilters.length > 0) {
            const filteredNotes = this.notes.filter(n => 
                n.tags && this.currentTagFilters.every(tag => n.tags.includes(tag))
            );
            filteredNotes.forEach(note => {
                this.flatTree.push({
                    type: 'note',
                    item: note,
                    depth: 0
                });
            });
            return this.flatTree;
        }
        
        // Add root folders
        const rootFolders = this.folders.filter(folder => !folder.parentId).sort((a, b) => 
            a.name.localeCompare(b.name, 'zh-CN')
        );
        rootFolders.forEach(folder => {
            this.flattenFolder(folder, 0);
        });
        
        // Add root notes
        const rootNotes = this.notes.filter(n => !n.folderId).sort((a, b) => 
            a.title.localeCompare(b.title, 'zh-CN')
        );
        rootNotes.forEach(note => {
            this.flatTree.push({
                type: 'note',
                item: note,
                depth: 0
            });
        });
        
        return this.flatTree;
    }
    
    // Recursively flatten folder
    flattenFolder(folder, depth) {
        this.flatTree.push({
            type: 'folder',
            item: folder,
            depth: depth
        });
        
        if (this.expandedFolders.has(folder.id)) {
            const subFolders = this.folders.filter(f => f.parentId === folder.id).sort((a, b) => 
                a.name.localeCompare(b.name, 'zh-CN')
            );
            subFolders.forEach(subFolder => {
                this.flattenFolder(subFolder, depth + 1);
            });
            
            const folderNotes = this.notes.filter(n => n.folderId === folder.id).sort((a, b) => 
                a.title.localeCompare(b.title, 'zh-CN')
            );
            folderNotes.forEach(note => {
                this.flatTree.push({
                    type: 'note',
                    item: note,
                    depth: depth + 1
                });
            });
        }
    }
    
    // Render virtual scroll viewport
    renderVirtualTree() {
        // Skip DOM updates during drag operations
        if (this.isDragging) return;
        
        const start = performance.now();
        const container = this.fileTreeContainer;
        if (!container) return;
        
        const flatTree = this.buildFlatTree();
        
        // If not many items, just render all without virtual scrolling
        if (flatTree.length <= 30) {
            let html = '';
            
            // Add tag filter header if needed
            if (this.tagFilterMode && this.currentTagFilters.length > 0) {
                const tagsHtml = this.currentTagFilters.map(tag => `
                    <span class="tag-filter-tag">
                        ${this.escapeHtml(tag)}
                        <button class="tag-filter-tag-close" data-tag="${this.escapeHtml(tag)}">×</button>
                    </span>
                `).join('');
                
                html += `
                    <div class="tag-filter-header">
                        <span class="tag-filter-label">标签筛选：</span>
                        ${tagsHtml}
                    </div>
                `;
            }
            
            // Render all items
            for (let i = 0; i < flatTree.length; i++) {
                const node = flatTree[i];
                if (node.type === 'folder') {
                    html += this.renderFolderVirtual(node.item, node.depth);
                } else {
                    html += this.renderNoteItemVirtual(node.item, node.depth);
                }
            }
            
            // Empty state
            if (flatTree.length === 0) {
                if (this.tagFilterMode) {
                    html = `
                        <div style="padding: 20px; text-align: center; color: var(--text-muted);">
                            <p>没有找到带此标签的笔记</p>
                        </div>
                    `;
                } else if (this.notes.length === 0 && this.folders.length === 0) {
                    html = `
                        <div style="padding: 20px; text-align: center; color: var(--text-muted);">
                            <p>还没有笔记</p>
                            <p style="font-size: 13px; margin-top: 8px;">点击「+」创建第一篇笔记</p>
                        </div>
                    `;
                }
            }
            
            this.fileTree.innerHTML = `<div class="file-tree-inner">${html}</div>`;
            return;
        }
        
        // Virtual scroll for many items
        const containerHeight = container.clientHeight;
        const scrollTop = container.scrollTop;
        
        // Calculate visible range
        const startIndex = Math.max(0, Math.floor(scrollTop / this.itemHeight) - this.bufferSize);
        const endIndex = Math.min(
            flatTree.length,
            Math.ceil((scrollTop + containerHeight) / this.itemHeight) + this.bufferSize
        );
        
        const totalHeight = flatTree.length * this.itemHeight;
        const offsetY = startIndex * this.itemHeight;
        
        // Log performance info periodically
        if (Math.random() < 0.05) { // 5% sampling to avoid spam
            const duration = performance.now() - start;
            console.log(`[Wordorbit Perf] Tree render: ${duration.toFixed(2)}ms, Items: ${flatTree.length}, Rendered: ${endIndex - startIndex}`);
        }
        
        let html = '';
        
        // Add tag filter header if needed
        if (this.tagFilterMode && this.currentTagFilters.length > 0) {
            const tagsHtml = this.currentTagFilters.map(tag => `
                <span class="tag-filter-tag">
                    ${this.escapeHtml(tag)}
                    <button class="tag-filter-tag-close" data-tag="${this.escapeHtml(tag)}">×</button>
                </span>
            `).join('');
            
            html += `
                <div class="tag-filter-header">
                    <span class="tag-filter-label">标签筛选：</span>
                    ${tagsHtml}
                </div>
            `;
        }
        
        // Render only visible items
        for (let i = startIndex; i < endIndex; i++) {
            const node = flatTree[i];
            if (node.type === 'folder') {
                html += this.renderFolderVirtual(node.item, node.depth);
            } else {
                html += this.renderNoteItemVirtual(node.item, node.depth);
            }
        }
        
        // Empty state
        if (flatTree.length === 0) {
            if (this.tagFilterMode) {
                html = `
                    <div style="padding: 20px; text-align: center; color: var(--text-muted);">
                        <p>没有找到带此标签的笔记</p>
                    </div>
                `;
            } else if (this.notes.length === 0 && this.folders.length === 0) {
                html = `
                    <div style="padding: 20px; text-align: center; color: var(--text-muted);">
                        <p>还没有笔记</p>
                        <p style="font-size: 13px; margin-top: 8px;">点击「+」创建第一篇笔记</p>
                    </div>
                `;
            }
        }
        
        this.fileTree.innerHTML = `
            <div class="file-tree-inner" style="height: ${totalHeight}px; position: relative;">
                <div style="transform: translateY(${offsetY}px); position: absolute; top: 0; left: 0; right: 0;">
                    ${html}
                </div>
            </div>
        `;
    }
    
    // Virtual scroll event handler
    onVirtualScroll() {
        // Skip virtual scroll updates during drag operations
        if (this.isDragging) return;
        
        // Use requestAnimationFrame for smooth scrolling
        if (!this.virtualScrollRAF) {
            this.virtualScrollRAF = requestAnimationFrame(() => {
                this.renderVirtualTree();
                this.virtualScrollRAF = null;
            });
        }
    }
    
    // Virtual folder renderer with depth
    renderFolderVirtual(folder, depth) {
        const isExpanded = this.expandedFolders.has(folder.id);
        const isSelected = this.currentFolderId === folder.id;
        
        return `
            <div class="folder" draggable="true" data-folder-id="${folder.id}" style="padding-left: ${depth * 20}px;">
                <div class="folder-header ${isSelected ? 'selected' : ''} ${isExpanded ? 'open' : ''}" data-folder-id="${folder.id}">
                    <span class="folder-toggle ${isExpanded ? 'open' : ''}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 18 15 12 9 6"></polyline>
                        </svg>
                    </span>
                    <div class="tree-item">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                        </svg>
                        <span>${this.escapeHtml(folder.name)}</span>
                    </div>
                </div>
                ${isExpanded ? '<div class="folder-content open"></div>' : '<div class="folder-content"></div>'}
            </div>
        `;
    }
    
    // Virtual note renderer with depth
    renderNoteItemVirtual(note, depth) {
        const isActive = this.currentNoteId === note.id;
        const tagsHtml = note.tags && note.tags.length > 0 
            ? note.tags.map(tag => `<span class="tree-item-tag" data-tag="${this.escapeHtml(tag)}">${this.escapeHtml(tag)}</span>`).join('') 
            : '';
        
        return `
            <div class="tree-item ${isActive ? 'active' : ''}" data-note-id="${note.id}" draggable="true" style="padding-left: ${24 + depth * 20}px;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span>${this.escapeHtml(note.title)}</span>
                ${tagsHtml}
            </div>
        `;
    }
}

// Add toast animations
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
    }
`;
document.head.appendChild(style);

// Delegate file tree click events
document.addEventListener('click', (e) => {
    // Click on tag to filter
    const tagItem = e.target.closest('.tree-item-tag[data-tag]');
    if (tagItem) {
        e.stopPropagation();
        const tag = tagItem.dataset.tag;
        window.wordorbit.filterByTag(tag);
    }
    
    // Clear tag filter
    const clearTagFilter = e.target.closest('#clearTagFilter');
    if (clearTagFilter) {
        window.wordorbit.clearTagFilter();
    }
    
    // Open note (only if not clicking a tag)
    const noteItem = e.target.closest('.tree-item[data-note-id]');
    if (noteItem && !e.target.closest('.tree-item-tag')) {
        const noteId = noteItem.dataset.noteId;
        window.wordorbit.openNote(noteId);
    }
    
    // Toggle folder
    const folderToggle = e.target.closest('.folder-toggle');
    if (folderToggle) {
        const folderHeader = folderToggle.closest('.folder-header');
        const folderId = folderHeader.dataset.folderId;
        if (folderId) {
            window.wordorbit.toggleFolder(folderId);
        }
    }
    
    // Click folder header to toggle
    const folderHeader = e.target.closest('.folder-header');
    if (folderHeader && !folderToggle) { // Not clicking toggle button
        const folderId = folderHeader.dataset.folderId;
        if (folderId) {
            window.wordorbit.toggleFolder(folderId);
        }
    }
    
    // Select directory
    const selectDirBtn = e.target.closest('#selectDirBtn');
    if (selectDirBtn) {
        window.wordorbit.selectDirectory();
    }
    

});

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.wordorbit = new WordorbitApp();
});
