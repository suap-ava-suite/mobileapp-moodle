// (C) Copyright 2015 Moodle Pty Ltd.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { ChangeDetectionStrategy, Component, OnInit, inject, output } from '@angular/core';
import { CoreSharedModule } from '@/core/shared.module';
import { PainelNativeComponent } from '../painel/painel-native';
import { AbertoEntry } from './aberto-entry';

@Component({
    selector: 'ifrn-aberto',
    imports: [CoreSharedModule, PainelNativeComponent],
    host: { '(document:ionBackButton)': 'onBack($event)' },
    changeDetection: ChangeDetectionStrategy.OnPush,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        ion-button { white-space: normal; min-height: 44px; }
    `],
    template: `
        @if (entry.panel(); as panel) {
            <ifrn-painel-native [data]="panel" [openOnly]="true" [busy]="entry.busy()"
                (openCourse)="entry.load($event.moodle_course_id)" (refresh)="entry.load()" (logout)="entry.logout()" />
        } @else {
            <ion-header>
                <ion-toolbar>
                    @if (!entry.signedIn()) {
                        <ion-buttons slot="start">
                            <ion-button aria-label="Voltar ao início" [disabled]="entry.busy()" (click)="back()">
                                <ion-icon slot="icon-only" name="arrow-back-outline" />
                            </ion-button>
                        </ion-buttons>
                    }
                    <ion-title>AVA Aberto</ion-title>
                </ion-toolbar>
            </ion-header>
            <ion-content class="ion-padding">
                @if (entry.error()) { <p role="alert">{{ entry.error() }}</p> }
                @if (entry.busy()) {
                    <p role="status"><ion-spinner /> Aguarde…</p>
                } @else if (entry.signedIn()) {
                    <ion-button expand="block" (click)="entry.logout()">Sair</ion-button>
                } @else if (entry.waiting()) {
                    <p role="status">Conclua o acesso no navegador e volte ao aplicativo.</p>
                    <ion-button expand="block" fill="outline" (click)="entry.cancel()">Cancelar</ion-button>
                } @else {
                    <h1>Explore os cursos</h1>
                    <ion-button expand="block" fill="outline" (click)="entry.catalog()">Abrir catálogo no navegador</ion-button>
                    <h2>Acesse sua conta</h2>
                    @for (provider of entry.providers(); track provider.url) {
                        <ion-button expand="block" (click)="entry.login(provider)">Entrar com {{ provider.name }}</ion-button>
                    }
                    @if (entry.form()) {
                        <ion-button expand="block" (click)="entry.login()">Usuário e senha</ion-button>
                    }
                    @if (!entry.providers().length && !entry.form()) {
                        <ion-button expand="block" (click)="entry.discover()">Tentar novamente</ion-button>
                    }
                }
            </ion-content>
        }
    `,
})
export class AbertoComponent implements OnInit {

    readonly entry = inject(AbertoEntry);
    readonly leave = output<void>();

    ngOnInit(): void {
        void this.entry.discover();
    }

    /**
     * Release an unfinished browser attempt before returning to the selector.
     *
     * @param event Ionic back dispatch.
     */
    onBack(event: Event): void {
        if (this.entry.signedIn()) {
            return;
        }
        const detail = (event as CustomEvent<{ register: (priority: number, handler: () => void) => void }>).detail;
        detail?.register(10, () => {
            if (!this.entry.busy()) {
                void this.back();
            }
        });
    }

    async back(): Promise<void> {
        await this.entry.cancel();
        this.leave.emit();
    }

}
