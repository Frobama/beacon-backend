# beacon-backend

**Orquestador** de Beacon. Expone la API GraphQL al frontend y reparte el trabajo entre los microservicios.

| | |
|---|---|
| Framework | NestJS + GraphQL |
| Hacia Alertas e Incidentes | gRPC |
| Hacia Notificaciones | NATS (request/reply y eventos) |
| Hacia el MCP | REST |
| Hacia el frontend | GraphQL (queries, mutations y subscriptions) |

## Contratos

```bash
make proto
```

- `src/gen/`: clientes gRPC y tipos de mensajes (no versionado).
- `proto/`: copia de los `.proto` que carga el transporte gRPC en tiempo de ejecución (no versionado).

## Entorno local

NATS corre desde [`beacon-infra`](https://github.com/Frobama/beacon-infra) (`make up`): `nats://localhost:4222`. Para simular Notificaciones ejecuta `node scripts/dev/fake-notifications.mjs`.

## Calidad

Meta de cobertura: **60% mínimo**, aplicada en el pipeline a partir de la Fase 3.

## Cómo ejecutar

```bash
make proto          # genera src/gen y exporta proto/
npm run build       # compila el backend
npm run start:dev   # requiere beacon-incidents corriendo en localhost:9090
```

GraphQL: <http://localhost:3000/graphql> (Apollo Sandbox).

## Variables de entorno

| Variable | Por defecto |
|---|---|
| `PORT` | `3000` |
| `INCIDENTS_GRPC_URL` | `localhost:9090` |
| `ALERTS_GRPC_URL` | `localhost:9091` |
| `NATS_URL` | `nats://localhost:4222` |
| `CORS_ORIGIN` | En desarrollo permite localhost:3000; opcional en producción para otro origen (lista separada por comas) |

## API (Fase 1)

```graphql
type Query {
  incidents(status: IncidentStatus, severity: Severity, service: String): [Incident!]!
  incident(id: ID!): Incident
}

type Mutation {
  createIncident(input: CreateIncidentInput!): Incident!
  acknowledgeIncident(id: ID!): Incident!
  resolveIncident(id: ID!): Incident!
}
```

## Tests

```bash
npm test
npm run test:cov    # el código generado no cuenta en la cobertura
```

## API (Fase 2)

GraphQL también expone `teams`, `onCall(teamId, at)`,
`escalationPolicies(teamId)`, `schedules(teamId)` y `createSchedule(input)`.
Cada incidente incluye `alerts` nullable; si Alertas no está disponible, el
incidente sigue devolviéndose con un error parcial y `alerts: null`.

Para desarrollo local:

```bash
make up
node scripts/dev/fake-notifications.mjs
npm run start:dev
```

El MCP queda pendiente para una fase posterior.

## Tiempo real y Kubernetes (Fase 3)

GraphQL sirve subscriptions `incidentOpened` e `incidentUpdated(id)` por WebSocket en `/graphql`. El backend consume `incident.opened`, `incident.acknowledged`, `incident.resolved`, `incident.severity_changed`, `incident.alert_attached`, `escalation.triggered` y `notification.sent` desde NATS sin queue group. La conexión reintenta indefinidamente y readiness pasa a no lista durante una desconexión. Las actualizaciones consultan `GetIncident` por gRPC para enviar el incidente completo. Para eventos de escalamiento y notificación espera 150 ms antes de consultar, porque Incidentes registra sus entradas de timeline de forma asíncrona; errores de mapeo o gRPC se registran y descartan sin cerrar la subscription.

El endpoint `GET /livez` indica que el proceso está vivo; `GET /readyz` responde 503 mientras NATS no esté conectado. Al apagar, Nest cierra las conexiones WebSocket y drena NATS. La cobertura de líneas mínima del pipeline es 60%.

Para Kubernetes, la imagen carga la copia de `proto/` generada por `make proto` y usa `/graphql` en el mismo host del frontend. La implementación consume `incident.alert_attached` según el formato JSON canónico de Contracts; su publicación depende de `beacon-contracts` v0.3.0 y de la entrega de `beacon-incidents`.
