import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { hasCode } from './errors.js';
import { PathUtils } from './path-utils.js';
import { ImplementationLogMigrator } from './implementation-log-migrator.js';
import { getGlobalDir } from './global-dir.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export class WorkspaceInitializer {
  private projectPath: string;
  private version: string;

  constructor(projectPath: string, version: string) {
    this.projectPath = projectPath;
    this.version = version;
  }

  async initializeWorkspace(): Promise<void> {
    // Create all necessary directories
    await this.initializeDirectories();

    // Copy template files
    await this.initializeTemplates();

    // Create user templates README
    await this.createUserTemplatesReadme();

    // Migrate implementation logs from JSON to Markdown format
    await this.migrateImplementationLogs();
  }
  
  private async initializeDirectories(): Promise<void> {
    const workflowRoot = PathUtils.getWorkflowRoot(this.projectPath);
    
    const directories = [
      'approvals',
      'archive', 
      'specs',
      'steering',
      'templates',
      'user-templates'
    ];
    
    for (const dir of directories) {
      const dirPath = join(workflowRoot, dir);
      try {
        await PathUtils.ensureDirWithinBases(dirPath, PathUtils.getProjectBases(this.projectPath));
      } catch (error) {
        console.error(PathUtils.describeRefusedFolder(dirPath, error));
      }
    }
  }
  
  private async initializeTemplates(): Promise<void> {
    const templatesDir = join(PathUtils.getWorkflowRoot(this.projectPath), 'templates');
    
    const templates = [
      'requirements-template',
      'design-template',
      'tasks-template',
      'product-template',
      'tech-template',
      'structure-template'
    ];
    
    for (const template of templates) {
      await this.copyTemplate(template, templatesDir);
    }
  }
  
  private async copyTemplate(templateName: string, targetDir: string): Promise<void> {
    // Use simple filename without version
    const targetFileName = `${templateName}.md`;
    const targetPath = join(targetDir, targetFileName);
    
    const sourcePath = join(__dirname, '..', 'markdown', 'templates', `${templateName}.md`);
    
    try {
      const content = await fs.readFile(sourcePath, 'utf-8');
      
      // Always overwrite to ensure latest template version is used
      const realPath = await PathUtils.resolveWritePathWithinBases(targetPath, PathUtils.getProjectBases(this.projectPath));
      await fs.writeFile(realPath, content, 'utf-8');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Failed to copy template ${templateName}: ${errorMessage}`);
    }
  }
  
  private async createUserTemplatesReadme(): Promise<void> {
    const readmePath = join(PathUtils.getWorkflowRoot(this.projectPath), 'user-templates', 'README.md');

    const readmeContent = `# Your own templates

A file in this folder replaces the default template of the same name in \`../templates/\`:

- \`requirements-template.md\`
- \`design-template.md\`
- \`tasks-template.md\`
- \`product-template.md\`
- \`tech-template.md\`
- \`structure-template.md\`

To start, copy a default template from \`../templates/\` into this folder and change the copy. Do not change the files in \`../templates/\`: they are written again every time the server starts.

## What happens with a template

The agent is told to look here first, and to use the default template if there is none here. It reads the file and writes the document with the same structure.

- Nothing fills in variables. Text such as \`{{projectName}}\` or \`[feature name]\` is only a hint for the agent.
- Nothing checks a template. If one has mistakes, correct it or delete it. Then the default is used again.
- Keep the task format of \`tasks-template.md\`, such as \`- [ ] 1. Task\`. The dashboard reads tasks from it.

The files in this folder belong to you and are never overwritten.
`;

    try {
      const realPath = await PathUtils.resolveWritePathWithinBases(readmePath, PathUtils.getProjectBases(this.projectPath));
      // The wx flag never replaces a file of the user
      await fs.writeFile(realPath, readmeContent, { encoding: 'utf-8', flag: 'wx' });
    } catch (error) {
      if (hasCode(error, 'EEXIST')) return;
      console.error(`Failed to create ${readmePath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Migrate implementation logs from JSON to Markdown format
   * Runs on server startup to handle automatic migration for existing specs
   */
  private async migrateImplementationLogs(): Promise<void> {
    try {
      const userDataDir = getGlobalDir();
      const specsDir = join(PathUtils.getWorkflowRoot(this.projectPath), 'specs');

      // Create user data directory if it doesn't exist
      await fs.mkdir(userDataDir, { recursive: true });

      const migrator = new ImplementationLogMigrator(userDataDir);
      await migrator.migrateAllSpecs(specsDir);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Implementation log migration failed: ${errorMessage}`);
      // Don't throw - migration failure shouldn't break server startup
    }
  }
}