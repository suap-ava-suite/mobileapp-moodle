const fs = require('node:fs');
const path = require('node:path');

const importLine = "import { IfrnCourseMenuComponent } from '@/MoodleIFRN/moodle-course/course-menu';";
const headerImportLine = "import { IfrnCourseHeaderComponent } from '@/MoodleIFRN/moodle-course/course-header';";
const breadcrumbImportLine = "import { IfrnCourseBreadcrumbComponent } from '@/MoodleIFRN/moodle-course/course-breadcrumb';";
const start = '<!-- BEGIN MoodleIFRN course menu -->';
const end = '<!-- END MoodleIFRN course menu -->';
const headerStart = '<!-- BEGIN MoodleIFRN course header -->';
const headerEnd = '<!-- END MoodleIFRN course header -->';
const breadcrumbStart = '<!-- BEGIN MoodleIFRN course breadcrumb -->';
const breadcrumbEnd = '<!-- END MoodleIFRN course breadcrumb -->';

/** Move apenas o Voltar do índice; atividades mantêm sua própria pilha nativa. */
function patchCourseBackButton(html) {
    const marker = '<!-- BEGIN MoodleIFRN course back -->';
    const endMarker = '<!-- END MoodleIFRN course back -->';
    const markedBlock = /<!-- BEGIN MoodleIFRN course back -->[\s\S]*?<!-- END MoodleIFRN course back -->/;
    const button = `${marker}\n        <ion-buttons slot="start" class="ifrn-course-back">\n            <ion-back-button text="" defaultHref="/main/home" aria-label="Voltar" />\n        </ion-buttons>\n        ${endMarker}`;

    if (html.includes(marker) || html.includes(endMarker)) {
        if (!markedBlock.test(html)) throw new Error('Marcadores incompletos do botão Voltar IFRN.');
        return html.replace(markedBlock, button);
    }

    const toolbar = html.match(/<ion-toolbar(?:\s[^>]*)?>[\s\S]*?<\/ion-toolbar>/);
    const nativeBack = /<ion-buttons\s+slot="start"\s*>\s*<ion-back-button\b[^>]*(?:\/>|>\s*<\/ion-back-button>)\s*<\/ion-buttons>/;
    if (!toolbar || !nativeBack.test(toolbar[0])) {
        throw new Error('Toolbar nativa do curso incompatível: botão Voltar IFRN não aplicado.');
    }
    const updated = toolbar[0].replace(nativeBack, '')
        .replace('</ion-toolbar>', `${button}\n    </ion-toolbar>`);

    return html.replace(toolbar[0], updated);
}

/** Injeta o cabeçalho padrão DSGOV IFRN no topo da página de índice do curso. */
function patchCourseHeaderTemplate(html) {
    const block = `${headerStart}\n    <ifrn-course-header [courseId]="course?.id ?? 0" [courseTitle]="title" (openSummary)="openCourseSummary()" />\n    ${headerEnd}`;
    const a = html.indexOf(headerStart);
    const b = html.indexOf(headerEnd);
    if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) {
        throw new Error('Marcadores incompletos do cabeçalho IFRN; confira index.html.');
    }
    if (a >= 0) {
        return html.slice(0, a) + block + html.slice(b + headerEnd.length);
    }
    if (!/<ion-header(?:\s[^>]*)?>/.test(html)) {
        throw new Error('Cabeçalho nativo do curso incompatível: ion-header não encontrado.');
    }

    return html.replace(/<ion-header(?:\s[^>]*)?>/, `$&\n    ${block}`);
}

/** Registra IfrnCourseHeaderComponent nos imports standalone de CoreCourseIndexPage. */
function patchCourseHeaderComponent(source) {
    if (!source.includes('CoreCourseIndexPage') || !/imports:\s*\[/.test(source)) {
        throw new Error('Página de índice do curso incompatível; cabeçalho IFRN não aplicado.');
    }
    let updated = source;
    if (!updated.includes(headerImportLine)) {
        const firstImport = updated.search(/^import\s/m);
        if (firstImport < 0) throw new Error('Imports do índice do curso não encontrados.');
        updated = updated.slice(0, firstImport) + headerImportLine + '\n' + updated.slice(firstImport);
    }
    const imports = updated.match(/imports:\s*\[([^\]]*)\]/);
    if (!imports) throw new Error('Lista de componentes do índice do curso não encontrada.');
    if (!imports[1].includes('IfrnCourseHeaderComponent')) {
        updated = updated.replace(/imports:\s*\[/, '$&\n        IfrnCourseHeaderComponent,');
    }

    return updated;
}

/** Injeta o breadcrumb DSGOV IFRN no topo do cabeçalho comum das atividades (core-course-module-info). */
function patchModuleBreadcrumbTemplate(html) {
    const block = `${breadcrumbStart}\n<ifrn-course-breadcrumb [courseId]="courseId" [module]="module" mode="module" />\n${breadcrumbEnd}`;
    const a = html.indexOf(breadcrumbStart);
    const b = html.indexOf(breadcrumbEnd);
    if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) {
        throw new Error('Marcadores incompletos do breadcrumb IFRN; confira core-course-module-info.html.');
    }
    if (a >= 0) {
        return html.slice(0, a) + block + html.slice(b + breadcrumbEnd.length);
    }
    if (!/<ion-item\b/.test(html)) {
        throw new Error('Template de core-course-module-info incompatível: ion-item não encontrado.');
    }

    return `${block}\n${html}`;
}

/** Registra IfrnCourseBreadcrumbComponent nos imports standalone de CoreCourseModuleInfoComponent. */
function patchModuleBreadcrumbComponent(source) {
    if (!source.includes('CoreCourseModuleInfoComponent') || !/imports:\s*\[/.test(source)) {
        throw new Error('Componente CoreCourseModuleInfoComponent incompatível; breadcrumb IFRN não aplicado.');
    }
    let updated = source;
    if (!updated.includes(breadcrumbImportLine)) {
        const firstImport = updated.search(/^import\s/m);
        if (firstImport < 0) throw new Error('Imports de CoreCourseModuleInfoComponent não encontrados.');
        updated = updated.slice(0, firstImport) + breadcrumbImportLine + '\n' + updated.slice(firstImport);
    }
    const imports = updated.match(/imports:\s*\[([^\]]*)\]/);
    if (!imports) throw new Error('Lista de imports de CoreCourseModuleInfoComponent não encontrada.');
    if (!imports[1].includes('IfrnCourseBreadcrumbComponent')) {
        updated = updated.replace(/imports:\s*\[/, '$&\n        IfrnCourseBreadcrumbComponent,');
    }

    return updated;
}

/** Adaptação mínima do núcleo, reaplicável e validada antes de gravar. */
function patchCourseMenu(projectRoot) {
    const base = path.join(projectRoot, 'src/core/features/course/pages/contents');
    const tsPath = path.join(base, 'contents.ts');
    const htmlPath = path.join(base, 'contents.html');
    const indexDir = path.join(projectRoot, 'src/core/features/course/pages/index');
    const indexHtmlPath = path.join(indexDir, 'index.html');
    const indexTsPath = path.join(indexDir, 'index.ts');
    const moduleInfoDir = path.join(projectRoot, 'src/core/features/course/components/module-info');
    const moduleInfoHtmlPath = path.join(moduleInfoDir, 'core-course-module-info.html');
    const moduleInfoTsPath = path.join(moduleInfoDir, 'module-info.ts');
    const previousIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
    const previousIndexTs = fs.readFileSync(indexTsPath, 'utf8');
    const hasModuleInfo = fs.existsSync(moduleInfoHtmlPath) && fs.existsSync(moduleInfoTsPath);
    const previousModuleInfoHtml = hasModuleInfo ? fs.readFileSync(moduleInfoHtmlPath, 'utf8') : '';
    const previousModuleInfoTs = hasModuleInfo ? fs.readFileSync(moduleInfoTsPath, 'utf8') : '';
    const indexHtml = patchCourseHeaderTemplate(patchCourseBackButton(previousIndexHtml));
    const indexTs = patchCourseHeaderComponent(previousIndexTs);
    const moduleInfoHtml = hasModuleInfo ? patchModuleBreadcrumbTemplate(previousModuleInfoHtml) : '';
    const moduleInfoTs = hasModuleInfo ? patchModuleBreadcrumbComponent(previousModuleInfoTs) : '';
    let source = fs.readFileSync(tsPath, 'utf8');
    let html = fs.readFileSync(htmlPath, 'utf8');
    const previousSource = source;
    const previousHtml = html;

    if (!source.includes('CoreCourseContentsPage') || !source.includes('CoreCourseFormatComponent')) {
        throw new Error('Página de conteúdos incompatível; menu IFRN não aplicado.');
    }
    // Moodle recente usa viewChild(); versões anteriores podem usar @ViewChild.
    const formatExpression = /formatComponent\s*=\s*viewChild(?:\.required)?\(/.test(source)
        ? 'formatComponent()'
        : /\bformatComponent\s*[?!]?\s*:\s*CoreCourseFormatComponent/.test(source) ? 'formatComponent' : null;
    if (!formatExpression || !/imports:\s*\[/.test(source) || !/<ion-content(?:\s[^>]*)?>/.test(html)) {
        throw new Error('Não foi possível localizar imports, formatComponent ou ion-content. Nenhum arquivo do curso foi gravado.');
    }
    if (!source.includes(importLine)) {
        // Preserva o cabeçalho/licença do núcleo.
        const firstImport = source.search(/^import\s/m);
        if (firstImport < 0) throw new Error('Imports do curso não encontrados.');
        source = source.slice(0, firstImport) + importLine + '\n' + source.slice(firstImport);
    }
    const imports = source.match(/imports:\s*\[([^\]]*)\]/);
    if (!imports) throw new Error('Lista de componentes do curso não encontrada.');
    if (!imports[1].includes('IfrnCourseMenuComponent')) {
        source = source.replace(/imports:\s*\[/, '$&\n        IfrnCourseMenuComponent,');
    }
    const block = `${start}\n    @if (dataLoaded && course) {\n        <ifrn-course-menu [courseId]="course.id" [format]="${formatExpression}" />\n    }\n    ${end}`;
    const a = html.indexOf(start);
    const b = html.indexOf(end);
    if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) {
        throw new Error('Marcadores incompletos do menu IFRN; confira contents.html.');
    }
    if (a >= 0) {
        html = html.slice(0, a) + block + html.slice(b + end.length);
    } else {
        html = html.replace(/<ion-content(?:\s[^>]*)?>/, '$&\n    ' + block);
    }
    if (source !== previousSource) fs.writeFileSync(tsPath, source);
    if (html !== previousHtml) fs.writeFileSync(htmlPath, html);
    if (indexHtml !== previousIndexHtml) fs.writeFileSync(indexHtmlPath, indexHtml);
    if (indexTs !== previousIndexTs) fs.writeFileSync(indexTsPath, indexTs);
    if (hasModuleInfo && moduleInfoHtml !== previousModuleInfoHtml) fs.writeFileSync(moduleInfoHtmlPath, moduleInfoHtml);
    if (hasModuleInfo && moduleInfoTs !== previousModuleInfoTs) fs.writeFileSync(moduleInfoTsPath, moduleInfoTs);
    return source !== previousSource
        || html !== previousHtml
        || indexHtml !== previousIndexHtml
        || indexTs !== previousIndexTs
        || (hasModuleInfo && (moduleInfoHtml !== previousModuleInfoHtml || moduleInfoTs !== previousModuleInfoTs));
}

module.exports = {
    patchCourseMenu,
    patchCourseBackButton,
    patchCourseHeaderTemplate,
    patchCourseHeaderComponent,
    patchModuleBreadcrumbTemplate,
    patchModuleBreadcrumbComponent,
};
