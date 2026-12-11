import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const code = buildSync({entryPoints:[fileURLToPath(new URL('../mobilemoodle/core_mobile/profile-refresh.ts', import.meta.url))], bundle:true,
    write:false, platform:'node', format:'cjs'}).outputFiles[0].text;
const oauthProfileCode = buildSync({entryPoints:[fileURLToPath(new URL('../mobilemoodle/core_mobile/oauth-profile.ts', import.meta.url))], bundle:true,
    write:false, platform:'node', format:'cjs'}).outputFiles[0].text;
const origin = 'https://ava.ifrn.edu.br';
const key = 'ifrn_suap_oauth_profile_v1';
function setup(profileOrigin = origin) {
    const storage = () => {
        const map = new Map();
        let writes = 0;
        return {getItem:k=>map.get(k) ?? null, setItem:(k,v)=>{writes++;map.set(k,v);},
            removeItem:k=>map.delete(k), get writes(){return writes;}};
    };
    const sessionStorage=storage(), localStorage=storage();
    const old={profile:{identificacao:'123',nome_usual:'Nome antigo',nome_exibicao:'Nome antigo',
        foto:'https://suap.ifrn.edu.br/photo',campus:{sigla:'CNAT'},_profile_origin:profileOrigin},
    identity:'123',expiresAt:Date.now()+60000};
    for (const s of [sessionStorage,localStorage]) {
        s.setItem(key,JSON.stringify(old)); s.setItem('ifrn_username','123');
        s.setItem('ifrn_painel_dashboard',JSON.stringify({diarios:[{id:99}]}));
    }
    const context={module:{exports:{}},URL,sessionStorage,localStorage};
    const oauthContext={module:{exports:{}},URL,sessionStorage,localStorage,Date};
    vm.runInNewContext(oauthProfileCode,oauthContext);
    oauthContext.module.exports.readOAuthProfile();
    vm.runInNewContext(code,context);
    const {refreshSavedProfileNames: update, preferVerifiedSuapDisplayName} = context.module.exports;
    return {update,preferVerifiedSuapDisplayName,sessionStorage,localStorage,old};
}
test('resposta válida atualiza ambos os snapshots, preservando foto, perfil, listas e prazo',()=>{
    const {update,sessionStorage,localStorage,old}=setup();
    let verified = false;
    assert.equal(update({id:7,matricula:'123',nome_usual:'Nome correto'},origin+'/api/v2/usuario/info/',origin,false,
        ()=>{verified=true;}),true);
    assert.equal(verified,true);
    for (const s of [sessionStorage,localStorage]) {
        const p=JSON.parse(s.getItem(key));
        assert.equal(p.profile.nome_usual,'Nome correto');
        assert.equal(p.profile.nome_exibicao,undefined);
        assert.equal(p.profile.foto,old.profile.foto);
        assert.deepEqual(p.profile.campus,old.profile.campus);
        assert.equal(p.expiresAt,old.expiresAt);
        assert.equal(JSON.parse(s.getItem('ifrn_painel_profile')).nome_usual,'Nome correto');
        assert.deepEqual(JSON.parse(s.getItem('ifrn_painel_dashboard')),{diarios:[{id:99}]});
    }
});

test('perfil idêntico não grava snapshots nem solicita recarregar o Painel',()=>{
    const {update,sessionStorage,localStorage}=setup();
    const incoming={id:7,matricula:'123',nome_usual:'Nome correto'};
    assert.equal(update(incoming,origin+'/api/v2/usuario/info/',origin),true);
    const before=sessionStorage.writes + localStorage.writes;
    const saved=localStorage.getItem(key);
    let verified = false;
    for(let i=0;i<20;i++) {
        assert.equal(update(incoming,origin+'/api/v2/usuario/info/',origin,false,()=>{verified=true;}),false);
    }
    assert.equal(verified,false);
    assert.equal(sessionStorage.writes + localStorage.writes,before);
    assert.deepEqual(JSON.parse(localStorage.getItem(key)),JSON.parse(saved));
    // Repara cópia persistida ausente sem obrigar a recarregar a tela inalterada.
    localStorage.removeItem(key);
    assert.equal(update(incoming,origin+'/api/v2/usuario/info/',origin),false);
    assert.deepEqual(JSON.parse(localStorage.getItem(key)),JSON.parse(saved));
    // Uma mudança posterior ainda precisa atualizar a interface.
    assert.equal(update({...incoming,nome_usual:'Outro nome oficial'},origin+'/api/v2/usuario/info/',origin),true);
});
test('não mistura contas, identidades conflitantes, respostas anônimas ou domínios',()=>{
    const {update,localStorage}=setup();
    const before=localStorage.getItem(key);
    for (const p of [{id:7,matricula:'456',nome_usual:'Outra conta'},
        {id:7,matricula:'123',identificacao:'456',nome_usual:'Conflito'},
        {id:0,matricula:'123',nome_usual:'Anônimo'}]) {
        let verified = false;
        assert.equal(update(p,origin+'/api/v2/usuario/info/',origin,false,()=>{verified=true;}),false);
        assert.equal(verified,false);
    }
    assert.equal(update({id:7,matricula:'123',nome_usual:'Outro ambiente'},
        'https://painel.ead.ifrn.edu.br/api/v2/usuario/info/',origin),false);
    assert.equal(localStorage.getItem(key),before);
    const other=setup('https://painel.ead.ifrn.edu.br');
    assert.equal(other.update({id:7,matricula:'123',nome_usual:'Nome'},origin+'/api/v2/usuario/info/',origin,true),false);
});

test('resposta autenticada sem mudanca do nome nao marca o perfil como fresco',()=>{
    const {update,localStorage}=setup();
    let freshMarked=false;
    assert.equal(update({id:7,matricula:'123',nome_usual:'Nome antigo'},origin+'/api/v2/usuario/info/',origin,false,
        ()=>{freshMarked=true;}),false);
    assert.equal(freshMarked,false);
    const saved=JSON.parse(localStorage.getItem(key));
    assert.equal(saved.profile.nome_usual,'Nome antigo');
    assert.equal(saved.profile._name_source,'GET /api/v2/usuario/info/');
    assert.equal(update({id:7,matricula:'123',nome_usual:'Nome correto'},origin+'/api/v2/usuario/info/',origin,false,
        ()=>{freshMarked=true;}),true);
    assert.equal(freshMarked,true);
    assert.equal(JSON.parse(localStorage.getItem(key)).profile.nome_usual,'Nome correto');
});
test('migração de snapshot legado exige autorização explícita da origem e mantém expiração',()=>{
    const {update,localStorage,sessionStorage,old}=setup(null);
    const p={id:7,matricula:'123',nome_usual:'Nome atualizado'};
    assert.equal(update(p,origin+'/api/v2/usuario/info/',origin),false);
    assert.equal(update(p,origin+'/api/v2/usuario/info/',origin,true),true);
    assert.equal(JSON.parse(localStorage.getItem(key)).expiresAt,old.expiresAt);
    const expired={...old,expiresAt:Date.now()-1};
    localStorage.setItem(key,JSON.stringify(expired));
    sessionStorage.setItem(key,JSON.stringify(expired));
    assert.equal(update(p,origin+'/api/v2/usuario/info/',origin,true),false);
});

test('nome_completo autenticado funciona como fallback quando os aliases estao ausentes',()=>{
    const {update,localStorage}=setup();
    assert.equal(update({id:7,matricula:'123',nome_completo:'Nome completo registrado'},
        origin+'/api/v2/usuario/info/',origin,false),true);
    assert.equal(JSON.parse(localStorage.getItem(key)).profile.nome_completo,'Nome completo registrado');
});

test('no primeiro login, usa o nome curto do SUAP da mesma identidade e conserva o restante do perfil do AVA', () => {
    const { preferVerifiedSuapDisplayName, old } = setup();
    const merged = preferVerifiedSuapDisplayName(old.profile, {
        identificacao: '123', nome_usual: 'Nome Usual', nome_registro: 'Nome Registrado Completo',
    });
    assert.equal(merged.nome_exibicao, 'Nome Usual');
    assert.equal(merged.nome_registro, undefined);
    assert.equal(merged.foto, old.profile.foto);
    assert.equal(merged.identificacao, old.profile.identificacao);
});

test('nome do SUAP de outra conta, com identidade conflitante ou sem nome curto não substitui o AVA', () => {
    const { preferVerifiedSuapDisplayName, old } = setup();
    for (const reply of [
        { identificacao: '456', nome_usual: 'Outra Conta' },
        { identificacao: '123', username: '456', nome_usual: 'Identidade Conflitante' },
        { identificacao: '123', nome_registro: 'Nome Registrado Completo' },
        { nome_usual: 'Sem Identificação' },
    ]) assert.equal(preferVerifiedSuapDisplayName(old.profile, reply), old.profile);
});

test('a revalidação do AVA não sobrescreve o nome curto já confirmado pelo SUAP', () => {
    const { update, preferVerifiedSuapDisplayName, sessionStorage, localStorage, old } = setup();
    const profile = preferVerifiedSuapDisplayName(old.profile, { identificacao: '123', nome_usual: 'Nome Usual' });
    const verified = JSON.stringify({ ...old, profile });
    for (const store of [sessionStorage, localStorage]) store.setItem(key, verified);
    assert.equal(update({ id: 7, matricula: '123', nome_usual: 'Nom Antig' }, origin + '/api/v2/usuario/info/', origin), false);
    for (const store of [sessionStorage, localStorage]) assert.deepEqual(JSON.parse(store.getItem(key)), JSON.parse(verified));
});
