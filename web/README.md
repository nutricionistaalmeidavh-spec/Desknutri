# P2 — contrato web (entrega parcial)
Base de referência: main v6.5.6 (cfb6d2316cde759b27d29427c3f3197ec6cbcaf8). Worker P1 existente: nutridesk-sync-p1, protocolo 1, recuperado do script publicado. Nenhum recurso Cloudflare foi modificado.
 
## O que existe aqui
- Cliente de transporte JavaScript sem dependências, com autenticação por credencial já derivada, token somente em memória, sessão, pull paginado, push com resultado explícito, vínculo de origem explícito e download autenticado.
- Testes de contrato com fetch simulado: `node --test web/sync-client.test.mjs`.
- Sem persistência de prontuários no browser, sem service worker, sem deploy, sem interface clínica. Não é produto utilizável ainda.

## Integração obrigatória
A API não implementa CORS. Servir frontend na mesma origem da API ou criar proxy estritamente controlado; o cliente usa caminhos relativos e não envia credenciais em redirects. Recuperar a derivação de credenciais do P0/P1 antes de ligar o formulário de senha: não inventar algoritmo ou parâmetros. Não chamar /link automaticamente; o servidor fixa o primeiro dispositivo de origem. Push exige origem vinculada, operações com ID estável de 32 hex e versão base. O status conflict/invalid_replay exige resolução explícita; não confirmar operação como gravada. Persistir cursor apenas junto da aplicação atômica dos registros, respeitando tombstones e referências. Testar isolamento e não persistir dados clínicos em caches públicos. 

## Bloqueio
A branch feat/p0-sincronizacao-sqlite do Work não existe no GitHub consultado; o workspace local original não está montado. Esta branch isolada preserva o trabalho recuperável sem alterar a main. Integrar com o código local original antes de implementar interfaces e deploy. A reprodução visual precisa usar as telas PySide6 e os temas reais da versão 6.5.6; não substituir por dashboard genérico.