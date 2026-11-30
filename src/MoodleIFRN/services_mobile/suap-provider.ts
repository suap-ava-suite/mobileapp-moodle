/** Seleciona apenas o provedor institucional anunciado por este Moodle. Os IDs variam entre ambientes. */
export function selectSuapProvider<T extends { name: string; url: string }>(providers: T[]): T | undefined {
    return providers.find(provider => /^suap(?:\s|$)/i.test(provider.name.trim()));
}
