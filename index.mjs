#!/usr/bin/env node
import fs from 'fs/promises';
import minimist from 'minimist';
import YAML from 'yaml';
import o2p from 'openapi-to-postmanv2';

async function readSpec(file) {
    const raw = await fs.readFile(file, 'utf8');
    if (/\.(ya?ml)$/i.test(file)) return YAML.parse(raw);
    return JSON.parse(raw);
}

function addTestsRecursively(node) {
    if (node.request) {
        const testScript = `
const maxMs = parseInt(pm.environment.get('maxResponseTime') || pm.collectionVariables.get('maxResponseTime') || '2000', 10);

pm.test('Status code é 2xx', function () {
  pm.expect(pm.response.code).to.be.within(200, 299);
});

pm.test('Tempo de resposta < ' + maxMs + 'ms', function () {
  pm.expect(pm.response.responseTime).to.be.below(maxMs);
});

pm.test('Content-Type presente', function () {
  const ct = pm.response.headers.get('Content-Type') || '';
  pm.expect(ct.length).to.be.above(0);
});

if (pm.response.code !== 204 && pm.request.method !== 'HEAD') {
  pm.test('Body não está vazio', function () {
    pm.expect(pm.response.text()).to.not.be.empty;
  });
}
`.trim();

        node.event = node.event || [];
        node.event.push({
            listen: 'test',
            script: { type: 'text/javascript', exec: testScript.split('\n') }
        });
    }
    if (node.item) node.item.forEach(addTestsRecursively);
}

(async () => {
    const argv = minimist(process.argv.slice(2));
    const input = argv.in || argv.i;
    const out = argv.out || argv.o || 'postman_collection.json';
    const name = argv.name || argv.n || 'API (gerado do Swagger)';
    const baseUrl = argv.baseUrl || argv.b || 'http://localhost:3000';

    if (!input) {
        console.error('Uso: node index.mjs --in spec.(yaml|json) [--out collection.json] [--name "Minha API"] [--baseUrl http://localhost:3000]');
        process.exit(1);
    }

    const openapi = await readSpec(input);

    await new Promise((resolve, reject) => {
        o2p.convert(
            { type: 'json', data: JSON.stringify(openapi) },
            {
                folderStrategy: 'Tags',
                requestParametersResolution: 'Example',
                exampleParametersResolution: 'Example',
                optimizeConversion: true
            },
            (err, res) => {
                if (err) return reject(err);
                if (!res.result) return reject(new Error(JSON.stringify(res.reason, null, 2)));

                const collection = res.output[0].data;
                collection.info = collection.info || {};
                collection.info.name = name;

                // Variáveis úteis p/ ambiente/coleção
                collection.variable = collection.variable || [];
                collection.variable.push({ key: 'baseUrl', value: baseUrl, type: 'string' });
                collection.variable.push({ key: 'maxResponseTime', value: '2000', type: 'string' });

                // Injeta testes em todos os requests
                addTestsRecursively(collection);

                fs.writeFile(out, JSON.stringify(collection, null, 2), 'utf8')
                    .then(() => resolve())
                    .catch(reject);
            }
        );
    });

    console.log('✅ Coleção gerada em', out);
})();
