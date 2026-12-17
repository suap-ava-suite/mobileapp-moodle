import { DownloadStatus } from '@/core/constants';
import { CoreCourse } from '@features/course/services/course';
import { CoreCourseHelper } from '@features/course/services/course-helper';
import { CoreCourseModulePrefetchDelegate as downloads } from '@features/course/services/module-prefetch-delegate';
import { CoreErrorHelper } from '@services/error-helper';
import { CoreNetwork } from '@services/network';
import { CoreAlerts } from '@services/overlays/alerts';
import { CoreLoadings } from '@services/overlays/loadings';
import { CoreSites } from '@services/sites';

// Keep activities that can start attempts or require a remote player out of this batch.
const readingTypes = new Set(['book', 'page', 'folder', 'resource']);

export async function downloadReadings(courseId: number, current: () => boolean): Promise<void> {
    const site = CoreSites.getCurrentSite();
    const active = () => current() && site === CoreSites.getCurrentSite();
    if (!site || !active()) {
        return;
    }

    if (site.isOfflineDisabled() || !site.canDownloadFiles()) {
        await CoreAlerts.showError('O ambiente não permite baixar arquivos.');

        return;
    }

    let loading: Awaited<ReturnType<typeof CoreLoadings.show>> | undefined =
        await CoreLoadings.show('Verificando leituras…', false);
    const dismiss = async () => {
        await loading?.dismiss();
        loading = undefined;
    };
    try {
        const sections = await CoreCourse.getSections(courseId, false, true, undefined, site.getId());
        if (!active()) {
            return;
        }

        const readings = CoreCourse.getSectionsModules(sections, {
            ignoreSection: section => CoreCourseHelper.isSectionStealth(section) || section.uservisible === false,
        }).filter(module => readingTypes.has(module.modname) && module.visibleoncoursepage !== 0 &&
            CoreCourseHelper.canUserViewModule(module));

        const pending: typeof readings = [];
        const updates = readings.length && CoreNetwork.isOnline()
            ? await downloads.getCourseUpdatesByCourseId(courseId).catch(() => false as const)
            : false;
        let saved = 0;
        for (const module of readings) {
            if (!active()) {
                return;
            }
            try {
                const status = await downloads.getModuleStatus(module, courseId, updates, true);
                if (status === DownloadStatus.DOWNLOADED) {
                    saved++;
                } else if (status === DownloadStatus.DOWNLOADABLE_NOT_DOWNLOADED || status === DownloadStatus.OUTDATED) {
                    pending.push(module);
                }
            } catch {
                // An unknown package status never counts as saved.
            }
        }

        if (pending.length && active() && CoreNetwork.isOnline()) {
            const size = await downloads.getDownloadSize(pending, courseId);
            await dismiss();
            if (!active()) {
                return;
            }

            await CoreAlerts.confirmDownloadSize(size, { alwaysConfirm: true });
            if (!active()) {
                return;
            }

            loading = await CoreLoadings.show('Baixando leituras…', false);
            for (const module of pending) {
                if (!active() || !CoreNetwork.isOnline()) {
                    break;
                }
                try {
                    await downloads.prefetchModule(module, courseId, true);
                    if (active() && await downloads.getModuleStatus(module, courseId, false, true) === DownloadStatus.DOWNLOADED) {
                        saved++;
                    }
                } catch {
                    // Keep the failed item pending and continue with the remaining files.
                }
            }
        }

        await dismiss();
        if (active()) {
            const summary = readings.length
                ? `O Moodle confirma ${saved} de ${readings.length} leituras baixadas. ` +
                    (saved < readings.length ? 'Confira os itens restantes em Baixar disciplina quando estiver online. ' : '')
                : 'Nenhum livro, página, pasta ou arquivo acessível encontrado. ';
            await CoreAlerts.show({
                header: 'Leituras offline',
                message: summary + 'Links e vídeos externos podem exigir internet. Provas e vídeos interativos ficam fora desta seleção.',
            });
        }
    } catch (error) {
        if (active() && !CoreErrorHelper.isCanceledError(error)) {
            throw error;
        }
    } finally {
        await dismiss();
    }
}
