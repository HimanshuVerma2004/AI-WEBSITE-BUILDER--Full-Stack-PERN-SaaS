import { Request, Response } from 'express';
import prisma from '../lib/prisma.js';
import openai from '../configs/openai.js';
import Stripe from 'stripe';
import { date } from 'better-auth';

// ========================
// Get user credits
// ========================
export const getUserCredits = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    res.json({ credits: user?.credits?? 0 });
  } catch (error: any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

// ========================
// Create User Project
// ========================
export const createUserProject = async (req: Request, res: Response) => {
  const userId = req.userId;

  try {
    const { initial_prompt } = req.body;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (user && user.credits < 5) {
      return res
        .status(403)
        .json({ message: 'add credits to create more projects' });
    }

    // Create project
    const project = await prisma.websiteProject.create({
      data: {
        name:
          initial_prompt.length > 50
            ? initial_prompt.substring(0, 47) + '...'
            : initial_prompt,
        initial_prompt,
        userId
      }
    });

    // Update user stats
    await prisma.user.update({
      where: { id: userId },
      data: { totalCreation: { increment: 1 } }
    });

    await prisma.conversation.create({
      data: {
        role: 'user',
        content: initial_prompt,
        projectId: project.id
      }
    });

    await prisma.user.update({
      where: { id: userId },
      data: { credits: { decrement: 5 } }
    });

    res.json({ projectId: project.id });

    // Enhance prompt
    const promptEnhanceResponse = await openai.chat.completions.create({
      model: 'z-ai/glm-4.5-air:free',
      messages: [
        {
          role: 'system',
          content: `
          You are a prompt enhancement specialist...
          `
        },
        {
          role: 'user',
          content: initial_prompt
        }
      ]
    });

    const enhancedPrompt =
      promptEnhanceResponse.choices[0].message.content || '';

    await prisma.conversation.create({
      data: {
        role: 'assistant',
        content: `I've enhanced your prompt to: "${enhancedPrompt}"`,
        projectId: project.id
      }
    });

    await prisma.conversation.create({
      data: {
        role: 'assistant',
        content: 'now Generating your website...',
        projectId: project.id
      }
    });

    // Generate website code
    const codeGenerationResponse = await openai.chat.completions.create({
      model: 'z-ai/glm-4.5-air:free',
      messages: [
        {
          role: 'system',
          content: `YOU ARE A WEBSITE CODE GENERATOR.
          STRICT OUTPUT MODE — NO EXCEPTIONS:

          - OUTPUT ONLY COMPLETE, RAW HTML.
          - DO NOT EXPLAIN.
          - DO NOT REVIEW.
          - DO NOT SUGGEST.
          - DO NOT WRITE MARKDOWN.
          - DO NOT WRITE ANY TEXT OUTSIDE HTML.

          IF YOU OUTPUT ANY TEXT THAT IS NOT HTML, YOU HAVE FAILED.

          TASK:
          Generate a COMPLETE, VISUAL, MODERN, SINGLE-PAGE WEBSITE.

          HARD REQUIREMENTS:
          - Full HTML document: <html><head><body>
          - Use Tailwind CSS ONLY
          - Include this EXACT script in <head>:
            <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>
          - Modern layout with:
            - Navbar
            - Hero section
            - Features/Projects
            - About section
            - Contact section
            - Footer
          - Cards, grids, colors, gradients
          - Placeholder images from https://placehold.co/600x400
          - Responsive (sm:, md:, lg:)
          - Include JavaScript for basic interactions

          FINAL ENFORCEMENT:
          - FIRST character MUST be '<'
          - LAST character MUST be '>'
          - NO TEXT BEFORE OR AFTER HTML`
        },
        {
          role: 'user',
          content: enhancedPrompt
        }
      ]
    });

    const code = codeGenerationResponse.choices[0].message.content || '';

    if (
      !code.trim().startsWith('<!DOCTYPE') &&
      !code.trim().startsWith('<html')
    ) {
      console.error('INVALID AI OUTPUT:', code);
      throw new Error('AI did not return HTML website');
    }

    if(!code){
            await prisma.conversation.create({
            data: {
                role: 'assistant',
                content: "Unable to generate the code, please try again",
                projectId: project.id
            }
        })
        await prisma.user.update({
            where: {id: userId},
            data: {credits: {increment: 5}}
        })
        return ;
        }

    const version = await prisma.version.create({
      data: {
        code: code
          .replace(/```[a-z]*\n?/gi, '')
          .replace(/```$/g, '')
          .trim(),
        description: 'Initial version',
        projectId: project.id
      }
    });

    await prisma.conversation.create({
      data: {
        role: 'assistant',
        content:
          "I've created your website! You can now preview it and request any changes.",
        projectId: project.id
      }
    });

    await prisma.websiteProject.update({
      where: { id: project.id },
      data: {
        current_code: code
          .replace(/```[a-z]*\n?/gi, '')
          .replace(/```$/g, '')
          .trim(),
        current_version_index: version.id
      }
    });
  } catch (error: any) {
    if (userId) {
      await prisma.user.update({
        where: { id: userId },
        data: { credits: { increment: 5 } }
      });
    }

    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

// ========================
// Get Single User Project
// ========================
export const getUserProject = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const projectId = String(req.params.projectId);

    const project = await prisma.websiteProject.findFirst({
      where: { id: projectId, userId: userId },
      include: {
        conversation: { orderBy: { timestamp: 'asc' } },
        versions: { orderBy: { timestamp: 'asc' } }
      }
    });

    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }

    res.json({ project });
  } catch (error: any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

// ========================
// Get All User Projects
// ========================
export const getUserProjects = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const projects = await prisma.websiteProject.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' }
    });

    res.json({ projects });
  } catch (error: any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

// ========================
// Toggle Publish
// ========================
export const togglePublish = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const projectId = String(req.params.projectId);

    const project = await prisma.websiteProject.findFirst({
      where: { id: projectId, userId: userId }
    });

    if (!project) {
      return res.status(404).json({ message: 'project not found' });
    }

    await prisma.websiteProject.update({
      where: { id: projectId },
      data: { isPublished: !project.isPublished }
    });

    res.json({
      message: project.isPublished
        ? 'Project Unpublished'
        : 'Project Published Successfully'
    });
  } catch (error: any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

// ========================
// Purchase Credits (TODO)
// ========================
export const purchaseCredits = async (req: Request, res: Response) => {
  try {
    interface Plan{
      credits: number;
      amount: number;
    }

    const plans = {
      basic: {credits: 100,amount:5},
      pro: {credits: 400,amount:19},
      enterprise: {credits: 1000,amount:49},
    }

    const userId = req.userId;
    const {planId} = req.body as {planId: keyof typeof plans}

    const origin = req.headers.origin as string;

    const plan: Plan = plans[planId]
    if(!plan){
      return res.status(404).json({message: 'Plan not found'});
    }

    const transaction = await prisma.transaction.create({
      data: {
        userId: userId!,
        planId: req.body.planId,
        amount: plan.amount,
        credits: plan.credits
      }
    })

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

    const session = await stripe.checkout.sessions.create({
      success_url: `${origin}/loading`,
      cancel_url: `${origin}`,
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `Ai Website Builder - ${plan.credits} Credits`
            },
            unit_amount: Math.floor(transaction.amount) * 100
          },
          quantity: 1
        },
      ],
      mode: 'payment',
      metadata: {
        transactionId: transaction.id,
        appId: 'ai-website-builder'
      },
      expires_at: Math.floor(Date.now() / 1000)+ 30*60,
    });

    res.json({payment_link:session.url})

  } catch (error: any) {
    console.log(error.code || error.message);
    res.status(500).json({message: error.message});
    
  }
};
