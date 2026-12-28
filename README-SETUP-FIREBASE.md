# IAgenda 2.3 — configuração do Firebase

## 1. Criar o projeto e registrar o app Web

1. Abra https://console.firebase.google.com/ e crie um projeto chamado IAgenda.
2. Em Configurações do projeto, adicione um aplicativo Web.
3. Copie o objeto `firebaseConfig` exibido pelo Firebase.
4. Substitua os valores de exemplo em `firebase-config.js` pelos valores reais.

A configuração do Firebase para Web não é uma senha privada. Não coloque senhas de usuário, chaves de conta de serviço ou credenciais administrativas nesse arquivo. A foto usada na tela de acesso é carregada do Unsplash; por isso, a fotografia exige conexão com a internet, enquanto o restante do layout mantém cores de reserva.

## 2. Ativar login por e-mail

No Firebase Console, abra **Authentication → Sign-in method** e habilite **E-mail/senha**.

## 3. Criar o Firestore e publicar as regras

1. Abra **Firestore Database** e crie o banco de dados.
2. Na seção **Regras**, publique o conteúdo de `firestore.rules`.
3. As regras permitem que cada usuário leia e altere apenas documentos em `users/{seuUid}/tasks`.

Não use regras abertas como `allow read, write: if true`.

## 4. Gerar a versão Web e APK

Depois de preencher `firebase-config.js`, envie os arquivos para o repositório. O workflow do GitHub instala as dependências, empacota o JavaScript com esbuild e compila o APK 2.3.

Para testar localmente:

```bash
npm install
mkdir -p www
cp index.html style.css manifest.json service-worker.js www/
cp -R assets www/
npm run build:web
```

Abra o projeto por um servidor local ou pelo APK; não use `file://` para testar o Firebase.

## 5. Importação de tarefas antigas

Na primeira entrada, se o Firestore estiver vazio e o aplicativo encontrar tarefas antigas neste dispositivo, ele perguntará se deseja importá-las para a conta. A escolha fica registrada por conta para evitar importações repetidas. A chave antiga `iagenda_tasks` é mantida como cópia local e não é apagada pelo processo.
