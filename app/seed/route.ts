import bcrypt from 'bcrypt';
import postgres from 'postgres';
import { customers, invoices, revenue, users } from '../lib/placeholder-data';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const sql = postgres(process.env.POSTGRES_URL!, { ssl: 'require' });

export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return new Response(null, { status: 404 });
  }

  try {
    await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(62489103)`;
      await tx`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`;

      await tx`
        CREATE TABLE IF NOT EXISTS users (
          id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password TEXT NOT NULL
        );
      `;

      await tx`
        CREATE TABLE IF NOT EXISTS customers (
          id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(255) NOT NULL,
          image_url VARCHAR(255) NOT NULL
        );
      `;

      await tx`
        CREATE TABLE IF NOT EXISTS invoices (
          id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
          customer_id UUID NOT NULL,
          amount INT NOT NULL,
          status VARCHAR(255) NOT NULL,
          date DATE NOT NULL
        );
      `;

      await tx`
        CREATE TABLE IF NOT EXISTS revenue (
          month VARCHAR(4) NOT NULL UNIQUE,
          revenue INT NOT NULL
        );
      `;

      for (const user of users) {
        const existingUser = await tx`SELECT id FROM users WHERE id = ${user.id}`;

        if (existingUser.length === 0) {
          const hashedPassword = await bcrypt.hash(user.password, 10);
          await tx`
            INSERT INTO users (id, name, email, password)
            VALUES (${user.id}, ${user.name}, ${user.email}, ${hashedPassword})
            ON CONFLICT (id) DO NOTHING;
          `;
        }
      }

      for (const customer of customers) {
        await tx`
          INSERT INTO customers (id, name, email, image_url)
          VALUES (${customer.id}, ${customer.name}, ${customer.email}, ${customer.image_url})
          ON CONFLICT (id) DO NOTHING;
        `;
      }

      const existingInvoices = await tx<
        { customer_id: string; amount: number; status: string; date: string }[]
      >`
        SELECT
          customer_id::text AS customer_id,
          amount,
          status,
          to_char(date, 'YYYY-MM-DD') AS date
        FROM invoices;
      `;
      const invoiceKeys = new Set(
        existingInvoices.map(({ customer_id, amount, status, date }) =>
          [customer_id.toLowerCase(), amount, status, date].join(':'),
        ),
      );

      for (const invoice of invoices) {
        const key = [
          invoice.customer_id.toLowerCase(),
          invoice.amount,
          invoice.status,
          invoice.date,
        ].join(':');

        if (invoiceKeys.has(key)) {
          continue;
        }

        await tx`
          INSERT INTO invoices (customer_id, amount, status, date)
          VALUES (${invoice.customer_id}, ${invoice.amount}, ${invoice.status}, ${invoice.date});
        `;
        invoiceKeys.add(key);
      }

      for (const entry of revenue) {
        await tx`
          INSERT INTO revenue (month, revenue)
          VALUES (${entry.month}, ${entry.revenue})
          ON CONFLICT (month) DO NOTHING;
        `;
      }
    });

    return Response.json({ message: 'Database seeded successfully' });
  } catch (error) {
    console.error('Database seeding failed:', error);
    return Response.json({ error: 'Database seeding failed' }, { status: 500 });
  }
}
