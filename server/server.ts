import express, { Request, Response } from 'express';

import 'dotenv/config';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './lib/auth';
import userRouter from './routes/userRoutes';
import projectRouter from './routes/projectRoutes';
import { stripeWebhook } from './controllers/stripeWebhook';

const app = express();

const port = 3000;
const corsOptions = {
  origin: [
    "http://localhost:5173",   // Vite dev
    "http://127.0.0.1:5173"
  ],
  credentials: true,
};

app.use(express.json({limit: '50mb'}));
app.use(cors(corsOptions));

app.post('/api/stripe', express.raw({type: 'application/json'}), stripeWebhook)

app.all(/^\/api\/auth\/.*/, toNodeHandler(auth));

app.get('/', (req: Request, res: Response) => {
    res.send('Server is Live!');
});

app.use('/api/user',userRouter);

app.use('/api/project',projectRouter);

app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});