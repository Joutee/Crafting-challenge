import neo4j from 'neo4j-driver';

export function connect() {
  const { NEO4J_PASSWORD, NEO4J_URI = 'bolt://localhost:7687', NEO4J_USER = 'neo4j' } = process.env;
  if (!NEO4J_PASSWORD) throw new Error('NEO4J_PASSWORD is required');
  return neo4j.driver(NEO4J_URI, neo4j.auth.basic(NEO4J_USER, NEO4J_PASSWORD), { disableLosslessIntegers: true });
}

export const database = { database: 'neo4j', routing: neo4j.routing.READ };
