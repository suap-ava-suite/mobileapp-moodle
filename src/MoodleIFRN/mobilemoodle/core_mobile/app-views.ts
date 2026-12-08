/*!
 * app-views.ts
 * ----------------------------------------------------------------------------
 * Monta o HTML das telas principais a partir dos <template>:
 *
 *   renderPainel(dashboard) → abas Diários / Autoinscrição + cards
 *   renderCurso(course, dashboard) → cabeçalho + seções expansíveis + atividades
 *
 * Também atualiza header (título/subtítulo) e dados do usuário na sidebar.
 */
import { App } from './namespace';
import { createCourseFavourites, favouriteCourseKey } from './course-favourites';
import { resolveCourseSite } from './course-target';

let favourites: ReturnType<typeof createCourseFavourites>;
let currentLists: PainelLists;

    /** Ícone Ionic por modname do Moodle (assign, forum, quiz…). */
    const ACTIVITY_ICONS: Record<string, string> = {
        assign: 'create-outline',
        forum: 'chatbubbles-outline',
        quiz: 'help-circle-outline',
        resource: 'document-text-outline',
        url: 'link-outline',
        page: 'document-outline',
        folder: 'folder-outline',
        book: 'book-outline',
        label: 'pricetag-outline',
        lesson: 'school-outline',
        scorm: 'cube-outline',
        h5pactivity: 'game-controller-outline',
        workshop: 'people-outline',
        choice: 'list-outline',
        feedback: 'chatbox-ellipses-outline',
        glossary: 'library-outline',
        wiki: 'globe-outline',
        data: 'server-outline',
        chat: 'chatbubble-outline',
        bigbluebuttonbn: 'videocam-outline',
        attendance: 'checkmark-done-outline',
    };

    /** Título e mensagem vazia de cada aba do painel. */
    const TAB_META: Record<PainelTabKey, { title: string; empty: string }> = {
        diarios: {
            title: 'Meus Diários',
            empty:
                'É possível que a Secretaria Acadêmica ainda não tenha lhe inserido em diário algum; neste caso, aguarde.',
        },
        coordenacoes: {
            title: 'Salas de Coordenação',
            empty: 'Não há salas de coordenação disponíveis para este usuário.',
        },
        autoinscricoes: {
            title: 'Cursos com Autoinscrição',
            empty:
                'Não há cursos com autoinscrição disponíveis no momento. Ajuste os filtros ou volte mais tarde.',
        },
    };

    interface PainelLists {
        diarios: DashboardCourse[];
        coordenacoes: DashboardCourse[];
        autoinscricoes: DashboardCourse[];
    }

    /** Atualiza avatar/nome no header e na sidebar a partir do dashboard. */
    function setUser(dashboard: DashboardData): void {
        const nome = dashboard.nome || 'Estudante';
        const letter = App.initials!(nome);
        const foto = dashboard.foto_url || dashboard.foto || dashboard.avatar_url || '';

        App.sidebarUserName = nome;

        if (App.toolbarAvatar) {
            App.toolbarAvatar.textContent = letter;
            App.toolbarAvatar.setAttribute('aria-label', 'Abrir perfil de ' + nome);
        }

        const nameEl = document.getElementById('sidebar-user-name');

        if (nameEl) {
            nameEl.textContent = nome;
        }

        if (App.menuUserInfo && App.menuUserInfo !== nameEl) {
            App.menuUserInfo.textContent = nome;
        }

        const profileBtn = document.getElementById('btn-toggle-profile');

        if (profileBtn) {
            let avatar = document.getElementById('menu-user-avatar');

            if (foto) {
                if (!avatar || avatar.tagName !== 'IMG') {
                    const img = document.createElement('img');

                    img.id = 'menu-user-avatar';
                    img.className = 'profile-image';
                    img.alt = 'Imagem de perfil';

                    if (avatar) {
                        avatar.replaceWith(img);
                    } else {
                        profileBtn.insertBefore(img, profileBtn.firstChild);
                    }

                    avatar = img;
                }

                (avatar as HTMLImageElement).src = foto;
            } else {
                if (!avatar || avatar.tagName === 'IMG') {
                    const div = document.createElement('div');

                    div.id = 'menu-user-avatar';
                    div.className = 'profile-image profile-image--initials';
                    div.setAttribute('aria-hidden', 'true');

                    if (avatar) {
                        avatar.replaceWith(div);
                    } else {
                        profileBtn.insertBefore(div, profileBtn.firstChild);
                    }

                    avatar = div;
                }

                avatar.className = 'profile-image profile-image--initials';
                avatar.textContent = letter;
            }
        }

        if (typeof App.applyUserFilter === 'function') {
            App.applyUserFilter(dashboard);
        }
    }

    /**
     * Separa as listas do Painel, incluindo os nomes legados courses e self_enrolments.
     *
     * @param dashboard Dados recebidos do Painel.
     * @returns Listas de diários, coordenações e autoinscrições. Um grupo ausente ou que não seja um array fica vazio.
     */
    function getPainelLists(dashboard: DashboardData): PainelLists {
        const diarios = dashboard.diarios || dashboard.courses || [];
        const coordenacoes = dashboard.coordenacoes || [];
        const autoinscricoes = dashboard.autoinscricoes || dashboard.self_enrolments || [];

        return {
            diarios: Array.isArray(diarios) ? diarios : [],
            coordenacoes: Array.isArray(coordenacoes) ? coordenacoes : [],
            autoinscricoes: Array.isArray(autoinscricoes) ? autoinscricoes : [],
        };
    }

    /**
     * Normaliza nomes dinâmicos usados em headings e cards.
     *
     * @param value Nome recebido para a tela.
     * @returns Nome aparado ou string vazia quando não há conteúdo.
     */
    function nonBlankName(value: string | null | undefined): string {
        return typeof value === 'string' ? value.trim() : '';
    }

    /**
     * Resolve o título exibido no card a partir dos nomes disponíveis.
     *
     * @param item Curso que fornece os nomes e o identificador.
     * @returns Nome válido aparado, ou Curso com o identificador quando disponível.
     */
    function itemName(item: DashboardCourse): string {
        const name = nonBlankName(item.name) || nonBlankName(item.fullname);

        return name || (item.id ? 'Curso ' + item.id : 'Curso');
    }

    /**
     * Resolve o rótulo de ambiente exibido no card.
     *
     * @param item Curso com os possíveis campos de ambiente.
     * @returns Primeiro rótulo disponível ou AVA Acadêmico quando os campos estão vazios.
     */
    function itemEnv(item: DashboardCourse): string {
        return item.moodle || item.environment || (item.ambiente && item.ambiente.titulo) || 'AVA Acadêmico';
    }

    /**
     * Preenche o card de um diário e conecta os controles de abertura e favorito presentes no template.
     *
     * @param course Diário a exibir e abrir no Moodle Mobile nativo.
     * @returns Fragmento do card ou nó de texto vazio se o template não estiver disponível.
     */
    function buildCourseCard(course: DashboardCourse): Node {
        const fragment = App.cloneTemplate!('tpl-painel-card');

        if (!fragment) {
            return document.createTextNode('');
        }

        const link = fragment.querySelector('.painel-card-link') as HTMLAnchorElement | null;
        const cardTitle = fragment.querySelector('.painel-card-title');
        const shortname = fragment.querySelector('.painel-card-header-shortname');
        const env = fragment.querySelector('.painel-card-header-env');
        const favBtn = fragment.querySelector('.painel-card-details-info-favourite');

        if (link) {
            wireCourseCardOpen(link, course);
        }

        if (cardTitle) {
            cardTitle.textContent = itemName(course);
        }

        if (shortname) {
            shortname.textContent = course.shortname || itemName(course);
        }

        if (env) {
            env.textContent = itemEnv(course);
        }

        if (favBtn) bindFavourite(favBtn as HTMLButtonElement, course);

        return fragment;
    }

    function bindFavourite(button: HTMLButtonElement, course: DashboardCourse): void {
        const key = favouriteCourseKey(course);
        const update = (target: Element, active: boolean): void => {
            target.classList.toggle('painel-card-details-info-favourite', !active);
            target.classList.toggle('painel-card-details-info-unfavourite', active);
            target.setAttribute('aria-pressed', String(active));
            target.setAttribute(
                'aria-label',
                (active ? 'Remover dos favoritos: ' : 'Adicionar aos favoritos: ') + itemName(course),
            );
            target.querySelector('ion-icon')?.setAttribute('name', active ? 'star' : 'star-outline');
        };
        button.dataset.favouriteKey = key || '';
        button.disabled = !favourites.canEdit(course);
        button.title = button.disabled ? 'Conta ou ambiente do curso não identificado' : 'Favorito salvo neste aparelho';
        update(button, favourites.isFavourite(course));
        button.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            try {
                const active = favourites.toggle(course);
                if (App.activeFilter?.situacao === 'favourites') {
                    const host = document.getElementById('painel-cards');
                    if (host) renderTabCards(host, App.activePainelTab || 'diarios', currentLists);
                } else {
                    // Atualiza também entradas repetidas do mesmo curso, sem
                    // reconstruir toda a lista nem repetir consultas ao AVA.
                    document.querySelectorAll('[data-favourite-key]').forEach(target => {
                        if ((target as HTMLElement).dataset.favouriteKey === key) update(target, active);
                    });
                }
            } catch {
                window.alert('Não foi possível salvar o favorito neste aparelho. Tente novamente.');
            }
        });
    }

    /**
     * Origem do site a partir do viewurl do diário (se houver).
     * Localhost/mock: ainda passa a origem — o Ionic resolveMoodleSiteUrl
     * troca para o AVA real; não bloquear o handoff aqui.
     */
    function siteUrlFromCourse(course: DashboardCourse): string | undefined {
        return resolveCourseSite(course);
    }

    /**
     * Toque no card → SEMPRE handoff Moodle Mobile nativo.
     * Nunca navega para #/curso/… (tela customizada de conteúdo é caminho errado).
     */
    function wireCourseCardOpen(link: HTMLAnchorElement, course: DashboardCourse): void {
        const moodleCourseId = course.moodle_course_id
            ?? (course.source === 'painel' ? Number(course.id) : NaN);
        const moodleSiteUrl = siteUrlFromCourse(course);

        link.href = '#';
        link.setAttribute('role', 'button');
        link.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!moodleSiteUrl) {
                window.alert('Não foi possível confirmar o ambiente deste curso. Atualize o Painel e tente novamente.');

                return;
            }

            // eslint-disable-next-line no-console
            console.log('[IFRN-COURSE] card-click');

            if (!Number.isFinite(moodleCourseId) || moodleCourseId <= 0) {
                // eslint-disable-next-line no-console
                console.warn(
                    '[IFRN-COURSE] card sem moodle_course_id — não abre detalhe SPA',
                    { id: course.id, source: course.source },
                );

                return;
            }

            if (typeof App.openMoodleCourse === 'function') {
                App.openMoodleCourse(
                    moodleCourseId,
                    course.name || course.fullname,
                    moodleSiteUrl,
                );

                return;
            }

            if (typeof App.resolveMoodleOpenUrl !== 'function') {
                // eslint-disable-next-line no-console
                console.warn('[IFRN-COURSE] resolveMoodleOpenUrl ausente no bundle');

                return;
            }

            // eslint-disable-next-line no-console
            console.log('[IFRN-COURSE] courseId recebido do Painel =', moodleCourseId);
            // eslint-disable-next-line no-console
            console.log('[IFRN-COURSE] leaving-mobilemoodle');

            window.location.assign(
                App.resolveMoodleOpenUrl!(
                    moodleCourseId,
                    course.name || course.fullname,
                    moodleSiteUrl,
                ),
            );
        });
    }

    /** Card de autoinscrição (botões matricula/acesso — API ainda mockada com alert). */
    function buildAutoinscricaoCard(course: DashboardCourse): Node {
        const fragment = App.cloneTemplate!('tpl-painel-card-autoinscricao');

        if (!fragment) {
            return document.createTextNode('');
        }

        const enrolled = Boolean(course.is_enrolled || course.enrolled);
        const link = fragment.querySelector('.painel-card-link') as HTMLAnchorElement | null;
        const cardTitle = fragment.querySelector('.painel-card-title');
        const shortname = fragment.querySelector('.painel-card-header-shortname');
        const env = fragment.querySelector('.painel-card-header-env');
        const enrolledBadge = fragment.querySelector('.painel-card-info-enrolled') as HTMLElement | null;
        const btnEnroll = fragment.querySelector('.btn-enroll') as HTMLElement | null;
        const btnAccess = fragment.querySelector('.btn-access') as HTMLElement | null;
        const btnUnenroll = fragment.querySelector('.btn-unenroll') as HTMLElement | null;

        const favouriteButton = fragment.querySelector<HTMLButtonElement>('[data-course-favourite]');
        if (favouriteButton) bindFavourite(favouriteButton, course);

        if (link) {
            wireCourseCardOpen(link, course);
        }

        if (cardTitle) {
            cardTitle.textContent = itemName(course);
        }

        if (shortname) {
            shortname.textContent = course.shortname || itemName(course);
        }

        if (env) {
            env.textContent = itemEnv(course);
        }

        if (enrolledBadge) {
            enrolledBadge.hidden = !enrolled;
        }

        if (btnEnroll) {
            btnEnroll.hidden = enrolled;
            btnEnroll.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();

                const courseId = course.moodle_course_id
                    ?? (course.source === 'painel' ? Number(course.id) : NaN);
                const ambienteId = Number(course.ambiente?.id || 2);

                if (
                    !Number.isFinite(courseId)
                    || courseId <= 0
                    || typeof App.resolvePainelEnrolUrl !== 'function'
                ) {
                    window.alert('Não foi possível identificar este curso para autoinscrição.');

                    return;
                }

                // O POST real é executado dentro da origem ava.ifrn.edu.br,
                // preservando cookie/CSRF apenas no InAppBrowser do Painel.
                if (typeof App.openPainelEnrol === 'function') {
                    App.openPainelEnrol(courseId, ambienteId);

                    return;
                }

                window.location.assign(App.resolvePainelEnrolUrl(courseId, ambienteId));
            });
        }

        if (btnAccess) {
            btnAccess.hidden = !enrolled;
            btnAccess.removeAttribute('href');
            btnAccess.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();

                // eslint-disable-next-line no-console
                console.log('[IFRN-COURSE] card-click');

                const moodleCourseId = course.moodle_course_id
                    ?? (course.source === 'painel' ? Number(course.id) : NaN);
                const moodleSiteUrl = siteUrlFromCourse(course);

                if (!moodleSiteUrl) {
                    window.alert('Não foi possível confirmar o ambiente deste curso. Atualize o Painel e tente novamente.');

                    return;
                }

                if (
                    !Number.isFinite(moodleCourseId)
                    || moodleCourseId <= 0
                ) {
                    return;
                }

                if (typeof App.openMoodleCourse === 'function') {
                    App.openMoodleCourse(
                        moodleCourseId,
                        course.name || course.fullname,
                        moodleSiteUrl,
                    );

                    return;
                }

                if (typeof App.resolveMoodleOpenUrl !== 'function') {
                    return;
                }

                // eslint-disable-next-line no-console
                console.log('[IFRN-COURSE] leaving-mobilemoodle');
                window.location.assign(
                    App.resolveMoodleOpenUrl!(
                        moodleCourseId,
                        course.name || course.fullname,
                        moodleSiteUrl,
                    ),
                );
            });
        }

        if (btnUnenroll) {
            btnUnenroll.hidden = !enrolled;
            btnUnenroll.addEventListener('click', () => {
                window.alert(
                    'O cancelamento de inscrição será liberado com a API de autoinscrição.',
                );
            });
        }

        return fragment;
    }

    function renderEmpty(host: HTMLElement, tabKey: PainelTabKey): void {
        const empty = App.cloneTemplate!('tpl-empty-cursos');

        if (!empty) {
            return;
        }

        const hint = empty.querySelector('.no-data__hint');
        const meta = TAB_META[tabKey] || TAB_META.diarios;

        if (hint) {
            hint.textContent = App.activeFilter?.situacao === 'favourites'
                ? 'Nenhum favorito nesta aba. Marque a estrela de um curso para encontrá-lo aqui.'
                : meta.empty;
        }

        host.appendChild(empty);
    }

    function renderTabCards(host: HTMLElement, tabKey: PainelTabKey, lists: PainelLists): void {
        const allItems: DashboardCourse[] = tabKey === 'autoinscricoes'
            ? lists.autoinscricoes
            : (tabKey === 'coordenacoes' ? lists.coordenacoes : lists.diarios);

        const items = App.activeFilter?.situacao === 'favourites'
            ? allItems.filter(course => favourites.isFavourite(course))
            : allItems;

        host.innerHTML = '';
        host.setAttribute('data-active-tab', tabKey);

        if (!items.length) {
            renderEmpty(host, tabKey);

            return;
        }

        const batch = document.createDocumentFragment();

        items.forEach((item) => {
            if (tabKey === 'autoinscricoes') {
                batch.appendChild(buildAutoinscricaoCard(item));
            } else {
                batch.appendChild(buildCourseCard(item));
            }
        });
        host.appendChild(batch);
    }

    function updateIntro(tabKey: PainelTabKey): void {
        const titleEl = document.getElementById('painel-intro-title');
        const staleIntro = document.getElementById('painel-intro-text');
        const meta = TAB_META[tabKey] || TAB_META.diarios;

        // Remove o parágrafo legado "Carregando..." (id antigo), se ainda vier de cache.
        staleIntro?.remove();

        if (titleEl) {
            titleEl.textContent = meta.title;
        }
    }

    /** Troca a aba ativa e redesenha os cards. */
    function setActiveTab(tabKey: PainelTabKey, lists: PainelLists): void {
        const tabs = document.querySelectorAll('#painel-tabs .ava-tab');
        const cardsHost = document.getElementById('painel-cards');

        tabs.forEach((tab) => {
            const active = tab.getAttribute('data-tab') === tabKey;

            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', active ? 'true' : 'false');
        });

        updateIntro(tabKey);

        if (cardsHost) {
            renderTabCards(cardsHost, tabKey, lists);
        }

        App.activePainelTab = tabKey;
    }

    function bindTabs(lists: PainelLists): void {
        const tabsHost = document.getElementById('painel-tabs');

        if (!tabsHost || tabsHost.dataset.bound === '1') {
            return;
        }

        tabsHost.dataset.bound = '1';
        tabsHost.addEventListener('click', (event) => {
            const target = event.target as Element | null;
            const tab = target?.closest('.ava-tab') as HTMLElement | null;

            if (!tab || (tab as HTMLButtonElement).disabled) {
                return;
            }

            const key = tab.getAttribute('data-tab') as PainelTabKey | null;

            if (!key || key === App.activePainelTab) {
                return;
            }

            setActiveTab(key, lists);
        });
    }

    /** Tela inicial: templates + abas + pull-to-refresh (ion-refresher). */
    function renderPainel(dashboard: DashboardData): void {
        if (App.title) {
            App.title.textContent = 'Painel AVA';
        }

        if (App.subtitle) {
            App.subtitle.textContent = 'Ambiente Virtual de Aprendizagem';
            App.subtitle.hidden = false;
        }

        setUser(dashboard);

        const lists = getPainelLists(dashboard);
        currentLists = lists;
        favourites = createCourseFavourites();
        App.onFilterChange = () => {
            const host = document.getElementById('painel-cards');
            if (host) renderTabCards(host, App.activePainelTab || 'diarios', lists);
        };
        const page = App.cloneTemplate!('tpl-painel');
        const initialTab: PainelTabKey =
            App.activePainelTab === 'autoinscricoes' || App.activePainelTab === 'coordenacoes'
                ? App.activePainelTab
                : 'diarios';

        App.dashboardPapel = dashboard.papel || dashboard.role || 'estudante';

        if (!page || !App.content) {
            return;
        }

        App.content.innerHTML = '';
        App.content.appendChild(page);

        App.updateFilterChip?.();
        bindTabs(lists);
        setActiveTab(initialTab, lists);

        const refresher = document.getElementById('painel-refresher') as HTMLElement & {
            addEventListener(type: 'ionRefresh', listener: (event: CustomEvent) => void): void;
        } | null;

        if (refresher) {
            refresher.addEventListener('ionRefresh', (event: CustomEvent) => {
                App.loadRoute?.(true).finally(() => {
                    const target = event.target as HTMLElement & { complete?: () => void };

                    target.complete?.();
                });
            });
        }
    }

    function activityIcon(modname: string): string {
        const key = String(modname || '').toLowerCase();

        return ACTIVITY_ICONS[key] || 'document-text-outline';
    }

    function activityLabel(modname: string): string {
        const key = String(modname || '').toLowerCase();

        if (!key) {
            return 'Atividade';
        }

        const map: Record<string, string> = {
            assign: 'Tarefa',
            forum: 'Fórum',
            quiz: 'Questionário',
            resource: 'Arquivo',
            url: 'URL',
            page: 'Página',
            folder: 'Pasta',
            book: 'Livro',
            label: 'Rótulo',
            lesson: 'Lição',
            scorm: 'SCORM',
            h5pactivity: 'H5P',
            workshop: 'Workshop',
            choice: 'Escolha',
            feedback: 'Pesquisa',
            glossary: 'Glossário',
            wiki: 'Wiki',
            data: 'Banco de dados',
            chat: 'Chat',
            bigbluebuttonbn: 'BigBlueButton',
            attendance: 'Frequência',
        };

        return map[key] || key;
    }

    /** Uma atividade dentro de um tópico (ícone + nome + status; link se houver URL). */
    function buildActivity(activity: CourseActivity): Node {
        const fragment = App.cloneTemplate!('tpl-curso-activity');

        if (!fragment) {
            return document.createTextNode('');
        }

        const item = fragment.querySelector('.activity-item') as HTMLAnchorElement | null;
        const icon = fragment.querySelector('.activity-item__icon ion-icon');
        const name = fragment.querySelector('.activity-item__name');
        const mod = fragment.querySelector('.activity-item__mod');
        const status = fragment.querySelector('.activity-item__status') as HTMLElement | null;
        const chevron = fragment.querySelector('.activity-item__chevron') as HTMLElement | null;
        const modname = activity.modname || activity.module || activity.type || '';
        const url = typeof activity.url === 'string' ? activity.url.trim() : '';

        if (icon) {
            icon.setAttribute('name', activityIcon(modname));
        }

        if (name) {
            name.textContent = activity.name || activity.title || 'Atividade';
        }

        if (mod) {
            mod.textContent = activityLabel(modname);
        }

        if (status && typeof activity.completion === 'boolean') {
            status.hidden = false;
            status.textContent = activity.completion ? 'Concluída' : 'Pendente';
            status.classList.toggle('activity-item__status--pending', !activity.completion);
        }

        if (item) {
            if (url) {
                item.href = url;
                item.target = '_blank';
                item.rel = 'noopener noreferrer';
                item.classList.add('activity-item--link');
                item.setAttribute(
                    'aria-label',
                    (activity.name || activity.title || 'Atividade') + ' (abrir)',
                );

                if (chevron) {
                    chevron.hidden = false;
                }
            } else {
                item.removeAttribute('href');
                item.setAttribute('role', 'listitem');
                item.classList.add('activity-item--static');
                item.addEventListener('click', (event) => {
                    event.preventDefault();
                });
            }
        }

        return fragment;
    }

    /** Expande/recolhe tópico ao clicar no header. */
    function bindSectionToggle(article: HTMLElement | null): void {
        if (!article) {
            return;
        }

        const header = article.querySelector('.topic-card__header');

        if (!header) {
            return;
        }

        header.addEventListener('click', () => {
            const open = article.classList.toggle('is-open');

            header.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    /**
     * Detalhe do curso: metadados + lista de seções.
     * O primeiro tópico abre por padrão (is-open).
     */
    function renderCurso(course: CourseData, dashboard: DashboardData): void {
        const courseTitle = nonBlankName(course.name) || 'Curso';

        if (App.title) {
            App.title.textContent = courseTitle;
        }

        if (App.subtitle) {
            App.subtitle.textContent = 'Painel AVA';
            App.subtitle.hidden = false;
        }

        setUser(dashboard);

        const progress = Math.max(0, Math.min(100, Number(course.progress || 0)));
        const page = App.cloneTemplate!('tpl-curso');

        if (!page || !App.content) {
            return;
        }

        App.content.innerHTML = '';
        App.content.appendChild(page);

        const breadcrumb = document.getElementById('curso-breadcrumb-name');
        const title = document.getElementById('curso-title');
        const teacher = document.getElementById('curso-teacher');
        const workload = document.getElementById('curso-workload');
        const progressText = document.getElementById('curso-progress-text');
        const progressLabel = document.getElementById('curso-progress-label');

        if (breadcrumb) {
            breadcrumb.textContent = courseTitle;
        }

        if (title) {
            title.textContent = courseTitle;
        }

        if (teacher) {
            teacher.textContent = course.teacher || '—';
        }

        if (workload) {
            workload.textContent = course.workload || '—';
        }

        if (progressText) {
            progressText.textContent = progress + '%';
        }

        if (progressLabel) {
            progressLabel.textContent = progress + '% concluído';
        }

        const envTag = document.getElementById('curso-env-tag');

        if (envTag && course.moodle) {
            envTag.textContent = course.moodle;
        }

        const courseId = course.id != null ? String(course.id) : '';
        const dashboardCourse = (dashboard.courses || dashboard.diarios || []).find(
            (item) => String(item.id) === courseId,
        );
        const externalUrl =
            course.external_url ||
            dashboardCourse?.viewurl ||
            dashboardCourse?.details_url ||
            'https://suap.ifrn.edu.br/edu/meus_diarios/';

        // Conteúdo do curso: Moodle Mobile nativo (toque no card do painel).
        // Esta página de detalhe é só fallback legado — sem botão “Abrir no Moodle”.

        const openExternal = document.getElementById('curso-open-external');

        if (openExternal && externalUrl) {
            openExternal.hidden = false;
            openExternal.setAttribute('href', externalUrl);
            openExternal.setAttribute('target', '_blank');
            openExternal.setAttribute('rel', 'noopener noreferrer');
        }

        const summary = course.summary || course.description || '';
        const summaryBlock = document.getElementById('curso-summary-block') as HTMLElement | null;
        const summaryEl = document.getElementById('curso-summary');

        if (summary && summaryBlock && summaryEl) {
            summaryEl.textContent = String(summary).replace(/<[^>]+>/g, ' ').trim();
            summaryBlock.hidden = !summaryEl.textContent;
        }

        const progressBar = document.getElementById('curso-progress-bar') as HTMLProgressElement | null;

        if (progressBar) {
            progressBar.value = progress / 100;
        }

        const sectionsHost = document.getElementById('curso-sections');
        const sections = course.sections || [];

        if (!sectionsHost) {
            return;
        }

        if (!sections.length) {
            sectionsHost.innerHTML = '<div class="empty-state"><p>Nenhuma seção disponível.</p></div>';

            return;
        }

        const batch = document.createDocumentFragment();

        sections.forEach((section: CourseSection, index: number) => {
            const item = App.cloneTemplate!('tpl-curso-section');

            if (!item) {
                return;
            }

            const activities = section.activities || section.modules || section.cms || [];
            const countEl = item.querySelector('.topic-card__count');
            const list = item.querySelector('.activity-list');
            const article = item.querySelector('.topic-card') as HTMLElement | null;
            const topicIndex = item.querySelector('.topic-index');
            const topicName = item.querySelector('.topic-name');
            const header = item.querySelector('.topic-card__header');

            if (topicIndex) {
                topicIndex.textContent = String(index + 1);
            }

            if (topicName) {
                topicName.textContent = nonBlankName(section.name) || ('Tópico ' + (index + 1));
            }

            const count = activities.length;

            if (countEl) {
                countEl.textContent = count === 1
                    ? '1 atividade'
                    : (count > 0 ? count + ' atividades' : 'Tópico da sala virtual');
            }

            if (list) {
                if (!count) {
                    const empty = document.createElement('p');

                    empty.className = 'activity-empty';
                    empty.textContent = 'Nenhuma atividade nesta seção.';
                    list.appendChild(empty);
                } else {
                    activities.forEach((activity: CourseActivity) => {
                        list.appendChild(buildActivity(activity));
                    });
                }
            }

            if (index === 0 && article && header) {
                article.classList.add('is-open');
                header.setAttribute('aria-expanded', 'true');
            }

            bindSectionToggle(article);
            batch.appendChild(item);
        });
        sectionsHost.appendChild(batch);
    }

    App.setUser = setUser;
    App.renderPainel = renderPainel;
    App.renderCurso = renderCurso;
