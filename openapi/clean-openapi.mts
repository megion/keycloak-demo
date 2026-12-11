/**
 * Ошибка TS2307: Cannot find module
 * '../models/AdminRealmsRealmTestSMTPConnectionPostRequest'
 * возникает из-за известного бага в OpenAPI Generator при работе со спецификацией
 * Keycloak Admin REST API
 * (в частности, эндпоинтом POST /admin/realms/{realm}/testSMTPConnection,
 * который помечен как deprecated: true).
 *
 * Причина
 * В спецификации Keycloak тело запроса (requestBody) у этого метода описано как встроенный
 * (inline) объект без жесткой схемы или как oneOf/anyOf/пустой object
 * (type: object с additionalProperties: true).
 *
 * Генератор typescript-fetch (или typescript-axios):
 * 1. В файле API (RealmsAdminApi.ts) создает импорт сгенерированного имени модели
 * AdminRealmsRealmTestSMTPConnectionPostRequest.
 * 2. Но при генерации самих моделей оптимизатор пропускает создание файла
 * AdminRealmsRealmTestSMTPConnectionPostRequest.ts,
 * так как считает его пустым объектом или алиасом
 * ({ [key: string]: string }).
 *
 * Решение
 * удалить из файла спецификации только один проблемный эндпоинт
 * /admin/realms/{realm}/testSMTPConnection
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

interface OpenApiSpec {
  paths?: Record<string, unknown>;
  [key: string]: unknown;
}

const specPath = path.resolve(process.cwd(), 'openapi.json');

const rawData = fs.readFileSync(specPath, 'utf8');
const spec: OpenApiSpec = JSON.parse(rawData);

const brokenEndpoint = '/admin/realms/{realm}/testSMTPConnection';

if (spec.paths && brokenEndpoint in spec.paths) {
  delete spec.paths[brokenEndpoint];
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 2), 'utf8');
  console.log(`Endpoint "${brokenEndpoint}" removed success.`);
} else {
  console.log(`Endpoint "${brokenEndpoint}" not found.`);
}
