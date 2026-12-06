(() => {
    'use strict';

    const NOTIFICATION_DURATION_MS = 3000;
    const ERROR_NOTIFICATION_DURATION_MS = 6000;

    const elements = Object.fromEntries([
        'app-version',
        'import-order-toggle', 'import-order-name-icon', 'import-order-random-icon',
        'image-upload', 'file-input',
        'game-mode-hint',
        'grid-settings', 'rows', 'columns', 'grid-mode-hint',
        'effect-settings', 'effect', 'effect-steps', 'effect-steps-text',
        'automatic-settings', 'interval-name', 'interval', 'interval-text',
        'notification', 'message',
        'empty-board', 'board-area', 'board-frame', 'column-labels', 'row-labels',
        'board', 'image', 'effect-canvas', 'tiles', 'distort-map',
        'image-navigation', 'previous-button', 'image-position', 'next-button',
        'game-controls', 'progress-toggle', 'play-button', 'reveal-button', 'reset-button',
    ].map((id) => [id, document.getElementById(id)]));

    const themeInputs = document.querySelectorAll('input[name="theme"]');
    const languageInputs = document.querySelectorAll('input[name="language"]');
    const gameModeInputs = document.querySelectorAll('input[name="game-mode"]');
    const gridModeInputs = document.querySelectorAll('input[name="grid-mode"]');
    const canvasEffects = Object.freeze({
        [GameEngine.Effect.PIXELATE]: Effects.drawPixelate,
        [GameEngine.Effect.SWIRL]: Effects.drawSwirl,
    });

    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? Session.Theme.DARK
        : Session.Theme.LIGHT;
    const browserLanguage = navigator.language.toLowerCase();
    const systemLanguage = browserLanguage === 'de' || browserLanguage.startsWith('de-')
        ? I18n.Language.DE
        : I18n.Language.EN;
    let session = Session.createSession(systemTheme, systemLanguage);
    let timer = null;
    let notificationTimer = null;
    let pixelCache = null;

    /**
     * Applies a session update and refreshes the UI only when it changes.
     * @param {(session: SessionState) => SessionState} transform - Session state update.
     * @returns {void}
     */
    function updateSession(transform) {
        const previousSession = session;
        session = transform(previousSession);
        if (session === previousSession) {
            return;
        }
        render(session, previousSession);
        syncTimer(session.game, previousSession.game);
    }

    /**
     * Applies a game update unless images are loading.
     * @param {(game: Game) => Game} transform - Game state update.
     * @returns {void}
     */
    function updateGame(transform) {
        updateSession((currentSession) => Session.applyGameChange(currentSession, transform));
    }

    /**
     * Updates the automatic reveal timer when its state or interval changes.
     * @param {Game} currentGame - Game after the update.
     * @param {Game} previousGame - Game before the update.
     * @returns {void}
     */
    function syncTimer(currentGame, previousGame) {
        if (GameEngine.isAutoRunning(currentGame) === GameEngine.isAutoRunning(previousGame) &&
            currentGame.intervalSeconds === previousGame.intervalSeconds) {
            return;
        }
        if (timer !== null) {
            window.clearInterval(timer);
        }
        timer = null;
        if (GameEngine.isAutoRunning(currentGame)) {
            timer = window.setInterval(() => {
                updateGame(GameEngine.revealNext);
            }, currentGame.intervalSeconds * 1000);
        }
    }

    /**
     * Updates static UI text, document language, and image alternative text.
     * @param {Language} language - Language for the document and UI labels.
     * @returns {void}
     */
    function renderLanguage(language) {
        document.documentElement.lang = language;
        document.querySelectorAll('[data-i18n]').forEach((element) => {
            element.textContent = I18n.translate(language, element.dataset.i18n);
        });
        elements['image'].alt = I18n.translate(language, 'image.alt');
        elements['progress-toggle'].title = I18n.translate(language, 'progress-toggle.title');
    }

    /**
     * Builds the board for the current image and grid.
     * @param {Game} game
     * @returns {void}
     */
    function buildBoard(game) {
        elements['row-labels'].replaceChildren();
        elements['column-labels'].replaceChildren();
        elements['tiles'].replaceChildren();
        if (!game.image) {
            return;
        }

        const frame = elements['board-frame'];
        frame.style.setProperty('--rows', String(game.grid.rows));
        frame.style.setProperty('--columns', String(game.grid.columns));
        frame.style.setProperty('--aspect-ratio', String(game.image.width / game.image.height));

        for (let row = 0; row < game.grid.rows; row++) {
            const label = document.createElement('span');
            label.textContent = GameEngine.rowNumber(row);
            elements['row-labels'].append(label);
        }
        for (let column = 0; column < game.grid.columns; column++) {
            const label = document.createElement('span');
            label.textContent = GameEngine.columnLetter(column);
            elements['column-labels'].append(label);
        }
        for (let row = 0; row < game.grid.rows; row++) {
            for (let column = 0; column < game.grid.columns; column++) {
                const label = document.createElement('span');
                label.className = 'tile-label';
                label.textContent = GameEngine.tileLabel(row, column);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'tile';
                button.dataset.row = String(row);
                button.dataset.column = String(column);
                button.append(label);
                elements['tiles'].append(button);
            }
        }
        elements['image'].src = game.image.url;
    }

    /**
     * Updates the UI, rebuilding the board only when its image or grid changes.
     * @param {SessionState} currentSession - Session after the update.
     * @param {SessionState} previousSession - Session before the update.
     * @returns {void}
     */
    function render(currentSession, previousSession) {
        const currentGame = currentSession.game;
        const previousGame = previousSession.game;
        if (previousSession.preferences.language !== currentSession.preferences.language) {
            renderLanguage(currentSession.preferences.language);
        }
        if (previousGame.image !== currentGame.image ||
            previousGame.grid.rows !== currentGame.grid.rows ||
            previousGame.grid.columns !== currentGame.grid.columns) {
            buildBoard(currentGame);
        }

        renderSettings(currentSession);
        renderGame(currentGame, previousGame, currentSession.upload === Session.UploadState.LOADING);
        renderActions(currentSession);
        renderNotification(currentSession, previousSession);
    }

    /**
     * Updates preferences and game settings, disabling controls while loading.
     * @param {SessionState} session
     * @returns {void}
     */
    function renderSettings(session) {
        const game = session.game;
        const loading = session.upload === Session.UploadState.LOADING;
        const automatic = GameEngine.isAutomatic(game);
        const effectMode = game.mode === GameEngine.GameMode.EFFECT;

        document.documentElement.dataset.theme = session.preferences.theme;
        themeInputs.forEach((input) => {
            input.checked = input.value === session.preferences.theme;
        });
        languageInputs.forEach((input) => {
            input.checked = input.value === session.preferences.language;
        });

        elements['import-order-toggle'].disabled = loading;
        elements['import-order-toggle'].title = I18n.translate(session.preferences.language,
            session.preferences.randomImportOrder ? 'import-order.random-hint' : 'import-order.name-hint');
        elements['import-order-name-icon'].hidden = session.preferences.randomImportOrder;
        elements['import-order-random-icon'].hidden = !session.preferences.randomImportOrder;
        elements['file-input'].disabled = loading;

        gameModeInputs.forEach((input) => {
            input.checked = input.value === game.mode;
            input.disabled = loading;
        });
        elements['game-mode-hint'].textContent = I18n.translate(session.preferences.language,
            `game-mode.${game.mode}-hint`);

        elements['grid-settings'].hidden = effectMode;
        elements['rows'].value = game.grid.rows;
        elements['columns'].value = game.grid.columns;
        elements['rows'].disabled = loading;
        elements['columns'].disabled = loading;
        gridModeInputs.forEach((input) => {
            input.checked = input.value === game.grid.mode;
            input.disabled = loading;
        });
        elements['grid-mode-hint'].textContent = I18n.translate(session.preferences.language,
            `grid-mode.${game.grid.mode}-hint`);
        elements['effect-settings'].hidden = !effectMode;
        elements['effect'].value = game.effect.type;
        elements['effect'].disabled = loading;
        elements['effect-steps'].disabled = loading;
        elements['effect-steps'].value = game.effect.steps;
        elements['effect-steps-text'].textContent = String(game.effect.steps);

        elements['automatic-settings'].hidden = !automatic;
        elements['interval-name'].textContent = I18n.translate(session.preferences.language,
            effectMode ? 'interval.step' : 'interval.tile');
        elements['interval'].value = game.intervalSeconds;
        elements['interval'].disabled = loading;
        elements['interval-text'].textContent = I18n.translate(session.preferences.language,
            game.intervalSeconds === 1 ? 'interval.one' : 'interval.other',
            {count: game.intervalSeconds});
    }

    /**
     * Draws a canvas effect only when it is visible and its inputs have changed.
     * @param {Game} currentGame - Game to display.
     * @param {Game} previousGame - Game before the update.
     * @param {number} strength - Current effect strength.
     * @returns {void}
     */
    function renderCanvasEffect(currentGame, previousGame, strength) {
        if (!currentGame.image || strength <= 0) {
            return;
        }

        const drawEffect = canvasEffects[currentGame.effect.type];
        if (!drawEffect) {
            return;
        }

        if (previousGame.mode === currentGame.mode &&
            previousGame.effect.type === currentGame.effect.type &&
            previousGame.effect.remainingSteps === currentGame.effect.remainingSteps &&
            previousGame.effect.steps === currentGame.effect.steps &&
            previousGame.image === currentGame.image) {
            return;
        }

        drawEffect(elements['effect-canvas'], pixelCache, strength);
    }

    /**
     * Updates effect strength and draws canvas effects.
     * @param {Game} currentGame - Game to display.
     * @param {Game} previousGame - Game before the update.
     * @param {number} strength - Current effect strength.
     * @returns {void}
     */
    function renderEffect(currentGame, previousGame, strength) {
        elements['board'].style.setProperty('--strength', String(strength));
        elements['distort-map'].setAttribute('scale', String(strength * Effects.MAX_DISTORT_SCALE));
        renderCanvasEffect(currentGame, previousGame, strength);
    }

    /**
     * Updates tile visibility.
     * @param {Game} game - Game to display.
     * @param {boolean} loading - Whether image processing blocks tile interaction.
     * @returns {void}
     */
    function renderTiles(game, loading) {
        const automatic = GameEngine.isAutomatic(game);
        const inProgress = GameEngine.gameState(game) === GameEngine.GameState.IN_PROGRESS;

        for (const button of elements['tiles'].children) {
            const row = Number(button.dataset.row);
            const column = Number(button.dataset.column);
            const hidden = GameEngine.isHidden(game, row, column);
            button.classList.toggle('hidden', hidden);
            button.disabled = loading || automatic || !inProgress || !hidden;
        }
    }

    /**
     * Updates tile visibility and effects, using cached pixels for canvas effects.
     * @param {Game} currentGame - Game to display.
     * @param {Game} previousGame - Game before the update.
     * @param {boolean} loading - Whether image processing blocks tile interaction.
     * @returns {void}
     */
    function renderGame(currentGame, previousGame, loading) {
        const effectMode = currentGame.mode === GameEngine.GameMode.EFFECT;
        const strength = GameEngine.effectStrength(currentGame);

        elements['board-frame'].dataset.mode = currentGame.mode;
        elements['empty-board'].hidden = currentGame.image !== null;
        elements['board-area'].hidden = currentGame.image === null;
        elements['row-labels'].hidden = effectMode;
        elements['column-labels'].hidden = effectMode;
        elements['tiles'].hidden = effectMode;
        elements['board'].dataset.effect = effectMode && strength > 0 ? currentGame.effect.type : 'none';

        if (effectMode) {
            renderEffect(currentGame, previousGame, strength);
        } else {
            renderTiles(currentGame, loading);
        }
    }

    /**
     * Updates image navigation, automatic reveal, and game controls.
     * @param {SessionState} session
     * @returns {void}
     */
    function renderActions(session) {
        const game = session.game;
        const loading = session.upload === Session.UploadState.LOADING;
        const state = GameEngine.gameState(game);
        const noImage = state === GameEngine.GameState.NO_IMAGE;
        const completed = state === GameEngine.GameState.COMPLETED;
        const progress = GameEngine.gameProgress(game);

        elements['image-navigation'].hidden = noImage || session.selection.images.length <= 1;
        elements['previous-button'].disabled = loading;
        elements['next-button'].disabled = loading;
        elements['image-position'].textContent = I18n.translate(session.preferences.language, 'image.position',
            {index: session.selection.index + 1, total: session.selection.images.length});

        elements['game-controls'].hidden = noImage;
        elements['progress-toggle'].textContent = session.preferences.progressAsPercent
            ? new Intl.NumberFormat(session.preferences.language,
                {style: 'percent', maximumFractionDigits: 0})
                .format(Math.min(progress.completed / progress.total, completed ? 1 : 0.99))
            : `${progress.completed}/${progress.total}`;

        elements['play-button'].hidden = !GameEngine.isAutomatic(game);
        elements['play-button'].disabled = loading || completed;
        elements['play-button'].textContent = I18n.translate(session.preferences.language,
            GameEngine.isAutoRunning(game) ? 'button.pause' : 'button.start');

        elements['reveal-button'].disabled = loading || completed;
        elements['reset-button'].disabled = loading;
    }

    /**
     * Translates the current message on every render;
     * restarts visibility only when its key or error status changes.
     * Loading messages remain visible until replaced.
     * @param {SessionState} currentSession - Session after the update.
     * @param {SessionState} previousSession - Session before the update, used to detect message changes.
     * @returns {void}
     */
    function renderNotification(currentSession, previousSession) {
        const notification = currentSession.notification ?? currentSession.game.notification;
        const previousNotification = previousSession.notification ?? previousSession.game.notification;

        elements['message'].textContent = notification
            ? I18n.translate(currentSession.preferences.language, notification.key)
            : '';

        if (notification?.key === previousNotification?.key &&
            notification?.error === previousNotification?.error) {
            return;
        }

        if (notificationTimer !== null) {
            window.clearTimeout(notificationTimer);
            notificationTimer = null;
        }

        elements['notification'].classList.toggle('error', notification?.error === true);
        elements['notification'].classList.toggle('visible', notification !== null);

        if (notification !== null && currentSession.upload !== Session.UploadState.LOADING) {
            notificationTimer = window.setTimeout(() => {
                elements['notification'].classList.remove('visible');
                notificationTimer = null;
            }, notification.error ? ERROR_NOTIFICATION_DURATION_MS : NOTIFICATION_DURATION_MS);
        }
    }

    /**
     * Releases newly created URLs, logs the failure, and leaves the committed images intact.
     * @param {string[]} urls - Object URLs created for the selection.
     * @param {unknown} error - Reason loading failed.
     * @param {string} message - Error translation key.
     * @returns {void}
     */
    function abortUpload(urls, error, message) {
        urls.forEach((url) => URL.revokeObjectURL(url));
        console.error('Image selection could not be loaded.', error);
        updateSession((currentSession) => Session.failImageLoading(currentSession, message));
    }

    /**
     * @param {string} url - Image object URL.
     * @param {boolean} [includePixels=true] - Whether to read pixels for image effects.
     * @returns {Promise<{imageData: GameImage, pixels: ImageData | null}>} Image metadata and optional scaled pixels.
     * Rejects if decoding, validation, or pixel reading fails. The caller retains the URL.
     */
    async function prepareImage(url, includePixels = true) {
        const image = new Image();
        image.src = url;
        try {
            await image.decode();
            const imageData = {url, width: image.naturalWidth, height: image.naturalHeight};
            if (!GameEngine.isValidImage(imageData)) {
                throw new Error('Invalid image dimensions.');
            }
            return {imageData, pixels: includePixels ? Effects.readPixels(image) : null};
        } finally {
            image.removeAttribute('src');
        }
    }

    /**
     * Sorts or shuffles selected files on import, reading pixels only for the first image.
     * Keeps the current images on failure and releases their URLs after a successful import.
     * @param {File[]} files - Selected files.
     * @returns {Promise<void>} Resolves after loading or reporting an error;
     * returns immediately if already loading.
     */
    async function loadFiles(files) {
        if (session.upload === Session.UploadState.LOADING) {
            return;
        }
        updateSession((currentSession) => Session.beginUpload(currentSession, files));
        if (session.upload !== Session.UploadState.LOADING) {
            return;
        }

        files = [...files];
        if (session.preferences.randomImportOrder) {
            for (let index = files.length - 1; index > 0; index--) {
                const other = Math.floor(Math.random() * (index + 1));
                [files[index], files[other]] = [files[other], files[index]];
            }
        } else {
            const collator = new Intl.Collator(session.preferences.language, {numeric: true, sensitivity: 'base'});
            files.sort((left, right) => collator.compare(left.name, right.name));
        }

        const urls = [];
        const images = [];
        let firstPixels = null;
        for (let index = 0; index < files.length; index++) {
            const file = files[index];
            if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
                abortUpload(urls, new Error('The selected file is not an image.'), 'error.upload-type');
                return;
            }
            try {
                const url = URL.createObjectURL(file);
                urls.push(url);
                const prepared = await prepareImage(url, index === 0);
                images.push(prepared.imageData);
                if (index === 0) {
                    firstPixels = prepared.pixels;
                }
            } catch (error) {
                abortUpload(urls, error, 'error.upload-decode');
                return;
            }
        }

        const previousImages = session.selection.images;
        const nextSession = Session.finishUpload(session, images);
        if (nextSession.selection.images === previousImages) {
            abortUpload(urls, new Error('Invalid image selection.'), 'error.upload-decode');
            return;
        }

        pixelCache = firstPixels;
        updateSession(() => nextSession);
        for (const image of previousImages) {
            URL.revokeObjectURL(image.url);
        }
    }

    /**
     * Prepares an existing image and resets the game without releasing image URLs.
     * @param {number} index - Index of the image to activate.
     * @returns {Promise<void>} Resolves after activation or reporting an error;
     * returns immediately if unavailable.
     */
    async function changeImage(index) {
        const previousSession = session;
        updateSession((currentSession) => Session.beginImageChange(currentSession, index));
        if (session === previousSession ||
            session.upload !== Session.UploadState.LOADING) {
            return;
        }
        let prepared;
        try {
            prepared = await prepareImage(session.selection.images[index].url);
        } catch (error) {
            console.error('Image could not be activated.', error);
            updateSession((currentSession) => Session.failImageLoading(currentSession, 'error.image-change'));
            return;
        }
        pixelCache = prepared.pixels;
        updateSession((currentSession) => Session.finishImageChange(currentSession, index));
    }

    /**
     * @param {-1 | 1} direction - Previous (-1) or next (1).
     * @returns {Promise<void>} Resolves after switching images;
     * returns immediately if switching is unavailable.
     */
    async function navigateImage(direction) {
        if (session.upload === Session.UploadState.LOADING || session.selection.images.length <= 1) {
            return;
        }
        await changeImage(Session.adjacentImageIndex(session, direction));
    }

    /**
     * Displays the loaded app version.
     * @returns {void}
     */
    function initializeVersion() {
        elements['app-version'].textContent = `v${APP_VERSION}`;
    }

    /**
     * Populates grid selectors and slider limits from engine constants.
     * @returns {void}
     */
    function initializeControls() {
        for (let count = 1; count <= GameEngine.MAX_ROWS; count++) {
            elements['rows'].append(new Option(String(count), String(count)));
        }
        for (let count = 1; count <= GameEngine.MAX_COLUMNS; count++) {
            elements['columns'].append(new Option(String(count), String(count)));
        }
        elements['interval'].max = GameEngine.MAX_INTERVAL;
        elements['effect-steps'].min = GameEngine.MIN_EFFECT_STEPS;
        elements['effect-steps'].max = GameEngine.MAX_EFFECT_STEPS;
    }

    /**
     * Registers theme, language, import order, and progress format handlers.
     * @returns {void}
     */
    function initializePreferenceListeners() {
        themeInputs.forEach((input) => {
            input.addEventListener('change', () => {
                updateSession((currentSession) =>
                    Session.changeTheme(currentSession, input.value));
            });
        });
        languageInputs.forEach((input) => {
            input.addEventListener('change', () => {
                updateSession((currentSession) =>
                    Session.changeLanguage(currentSession, input.value));
            });
        });
        elements['import-order-toggle'].addEventListener('click', () =>
            updateSession(Session.toggleImportOrder));
        elements['progress-toggle'].addEventListener('click', () =>
            updateSession(Session.toggleProgressFormat));
    }

    /**
     * Registers file selection and drag and drop handlers.
     * @returns {void}
     */
    function initializeFileListeners() {
        window.addEventListener('dragover', (event) => event.preventDefault());
        window.addEventListener('drop', (event) => event.preventDefault());
        elements['image-upload'].addEventListener('dragover', (event) => {
            event.dataTransfer.dropEffect = 'copy';
            elements['image-upload'].classList.add('dragging');
        });
        elements['image-upload'].addEventListener('dragleave', () => {
            elements['image-upload'].classList.remove('dragging');
        });
        elements['image-upload'].addEventListener('drop', async (event) => {
            elements['image-upload'].classList.remove('dragging');
            await loadFiles(Array.from(event.dataTransfer.files));
        });
        elements['file-input'].addEventListener('change', async (event) => {
            const files = Array.from(event.target.files);
            event.target.value = '';
            await loadFiles(files);
        });
    }

    /**
     * Registers game mode, grid, effect, and interval handlers.
     * @returns {void}
     */
    function initializeGameSettingListeners() {
        gameModeInputs.forEach((input) => {
            input.addEventListener('change', () => {
                updateGame((currentGame) => GameEngine.changeMode(currentGame, input.value));
            });
        });

        elements['rows'].addEventListener('change', (event) => {
            updateGame((currentGame) => GameEngine.changeGrid(
                currentGame, Number(event.target.value), currentGame.grid.columns));
        });
        elements['columns'].addEventListener('change', (event) => {
            updateGame((currentGame) => GameEngine.changeGrid(
                currentGame, currentGame.grid.rows, Number(event.target.value)));
        });

        gridModeInputs.forEach((input) => {
            input.addEventListener('change', () => {
                updateGame((currentGame) => GameEngine.changeGridMode(currentGame, input.value));
            });
        });

        elements['effect'].addEventListener('change', (event) => {
            updateGame((currentGame) =>
                GameEngine.changeEffect(currentGame, event.target.value));
        });
        elements['effect-steps'].addEventListener('input', (event) => {
            updateGame((currentGame) =>
                GameEngine.changeEffectSteps(currentGame, Number(event.target.value)));
        });

        elements['interval'].addEventListener('input', (event) => {
            updateGame((currentGame) =>
                GameEngine.changeInterval(currentGame, Number(event.target.value)));
        });
    }

    /**
     * Registers board, image navigation, and game action handlers.
     * @returns {void}
     */
    function initializeGameActionListeners() {
        elements['tiles'].addEventListener('click', (event) => {
            const button = event.target.closest('button[data-row]');
            if (button && !button.disabled) {
                updateGame((currentGame) => GameEngine.revealManually(
                    currentGame, Number(button.dataset.row), Number(button.dataset.column)));
            }
        });

        elements['previous-button'].addEventListener('click', async () => {
            await navigateImage(-1);
        });
        elements['next-button'].addEventListener('click', async () => {
            await navigateImage(1);
        });

        elements['play-button'].addEventListener('click', () => updateGame(GameEngine.togglePause));
        elements['reveal-button'].addEventListener('click', () => updateGame(GameEngine.revealAll));
        elements['reset-button'].addEventListener('click', () => updateGame(GameEngine.resetGame));
    }

    initializeVersion();
    initializeControls();
    initializePreferenceListeners();
    initializeFileListeners();
    initializeGameSettingListeners();
    initializeGameActionListeners();
    renderLanguage(session.preferences.language);
    buildBoard(session.game);
    render(session, session);
})();
