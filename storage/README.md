# Armazenamento de imagens (SeaweedFS)

`s3.json` define as credenciais da API e o acesso anônimo: **leitura** do bucket `cafe-menu` (é o cardápio público);
listar, enviar e apagar só com a chave da API.

**Só para desenvolvimento.** A chave `cafe_secret_dev` é pública no repositório. Em produção use Cloudflare R2
(`S3_REGION=auto`, endpoint da conta, `S3_PUBLIC_URL` do domínio público do bucket) e um segredo próprio.
A API recusa a chave de desenvolvimento quando `ENVIRONMENT=prod`.
