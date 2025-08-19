// kilocode_change - new file
import * as vscode from "vscode"
import * as path from "path"
import { spawnSync } from "child_process"
import { shouldExcludeLockFile } from "./exclusionUtils"
import { RooIgnoreController } from "../../core/ignore/RooIgnoreController"

export interface GitChange {
	filePath: string
	status: string
}

export interface GitOptions {
	staged: boolean
}

export interface GitProgressOptions extends GitOptions {
	onProgress?: (percentage: number) => void
}

export interface GitRepository {
	inputBox: { value: string }
	rootUri?: vscode.Uri
}

export interface CodeChangeAnalysis {
	fileTypes: Set<string>
	changePatterns: string[]
	functionsChanged: string[]
	classesChanged: string[]
	importsChanged: string[]
	configChanges: string[]
	testChanges: string[]
	documentationChanges: string[]
	primaryChangeType: string
	suggestedScope: string
	changeSummary: string
}

/**
 * Utility class for Git operations using direct shell commands
 */
export class GitExtensionService {
	private ignoreController: RooIgnoreController | null = null
	private targetRepository: GitRepository | null = null

	/**
	 * Configures the repository context for multi-workspace scenarios
	 */
	public configureRepositoryContext(resourceUri?: vscode.Uri): void {
		const newTargetRepository = this.determineTargetRepository(resourceUri)
		if (newTargetRepository && newTargetRepository !== this.targetRepository) {
			this.targetRepository = newTargetRepository

			// Create new ignore controller with the updated workspace root
			const newWorkspaceRoot = this.targetRepository?.rootUri?.fsPath
			if (newWorkspaceRoot) {
				this.ignoreController?.dispose()
				this.ignoreController = new RooIgnoreController(newWorkspaceRoot)
				this.ignoreController.initialize()
			}
		}
	}

	private determineTargetRepository(resourceUri?: vscode.Uri): GitRepository | null {
		try {
			const gitExtension = vscode.extensions.getExtension("vscode.git")
			if (!gitExtension || !gitExtension.isActive) {
				return null
			}

			const gitApi = gitExtension?.exports.getAPI(1)
			for (const repo of gitApi?.repositories ?? []) {
				if (repo.rootUri && resourceUri?.fsPath.startsWith(repo.rootUri.fsPath)) {
					return repo
				}
			}

			return gitApi.repositories[0] // Fallback to first repository
		} catch (error) {
			console.error("Error determining target repository:", error)
			return null
		}
	}

	/**
	 * Gathers information about changes (staged or unstaged)
	 */
	public async gatherChanges(options: GitProgressOptions): Promise<GitChange[]> {
		try {
			const statusOutput = this.getStatus(options)
			if (!statusOutput.trim()) {
				return []
			}

			const changes: GitChange[] = []
			const lines = statusOutput.split("\n").filter((line: string) => line.trim())
			const workspaceRoot = this.targetRepository?.rootUri?.fsPath || process.cwd()

			for (const line of lines) {
				if (line.length < 2) continue

				const statusCode = line.substring(0, 1).trim()
				const filePath = line.substring(1).trim()

				changes.push({
					filePath: path.join(workspaceRoot, filePath),
					status: this.getChangeStatusFromCode(statusCode),
				})
			}

			return changes
		} catch (error) {
			const changeType = options.staged ? "staged" : "unstaged"
			console.error(`Error gathering ${changeType} changes:`, error)
			return []
		}
	}

	/**
	 * Sets the commit message in the Git input box
	 */
	public setCommitMessage(message: string): void {
		if (this.targetRepository) {
			this.targetRepository.inputBox.value = message
			return
		}

		// Fallback to clipboard if VS Code Git Extension API is not available
		this.copyToClipboardFallback(message)
	}

	/**
	 * Runs a git command with arguments and returns the output
	 * @param args The git command arguments as an array
	 * @returns The command output as a string
	 */
	public spawnGitWithArgs(args: string[]): string {
		try {
			const workspaceRoot = this.targetRepository?.rootUri?.fsPath || process.cwd()
			const result = spawnSync("git", args, {
				cwd: workspaceRoot,
				encoding: "utf8",
				stdio: ["ignore", "pipe", "pipe"],
			})

			if (result.error) {
				throw result.error
			}

			if (result.status !== 0) {
				throw new Error(`Git command failed with status ${result.status}: ${result.stderr}`)
			}

			return result.stdout
		} catch (error) {
			console.error(`Error executing git command: git ${args.join(" ")}`, error)
			throw error
		}
	}

	private async getDiffForChanges(options: GitProgressOptions): Promise<string> {
		const { staged, onProgress } = options
		try {
			const diffs: string[] = []
			const args = staged ? ["diff", "--name-only", "--cached"] : ["diff", "--name-only"]
			const files = this.spawnGitWithArgs(args)
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => line.length > 0)

			let processedFiles = 0
			for (const filePath of files) {
				if (this.ignoreController?.validateAccess(filePath) && !shouldExcludeLockFile(filePath)) {
					const diff = this.getGitDiff(filePath, { staged }).trim()
					diffs.push(diff)
				}

				processedFiles++
				if (onProgress && files.length > 0) {
					const percentage = (processedFiles / files.length) * 100
					onProgress(percentage)
				}
			}

			return diffs.join("\n")
		} catch (error) {
			const changeType = staged ? "staged" : "unstaged"
			console.error(`Error generating ${changeType} diff:`, error)
			return ""
		}
	}

	private getStatus(options: GitOptions): string {
		const { staged } = options
		const args = staged ? ["diff", "--name-status", "--cached"] : ["diff", "--name-status"]
		return this.spawnGitWithArgs(args)
	}

	private getSummary(options: GitOptions): string {
		const { staged } = options
		const args = staged ? ["diff", "--cached", "--stat"] : ["diff", "--stat"]
		return this.spawnGitWithArgs(args)
	}

	private getGitDiff(filePath: string, options: GitOptions): string {
		const { staged } = options
		const args = staged ? ["diff", "--cached", "--", filePath] : ["diff", "--", filePath]
		return this.spawnGitWithArgs(args)
	}

	private getCurrentBranch(): string {
		return this.spawnGitWithArgs(["branch", "--show-current"])
	}

	private getRecentCommits(count: number = 5): string {
		return this.spawnGitWithArgs(["log", "--oneline", `-${count}`])
	}

	/**
	 * Analyzes code changes to extract semantic information
	 */
	private analyzeCodeChanges(diff: string, changes: GitChange[]): CodeChangeAnalysis {
		const analysis: CodeChangeAnalysis = {
			fileTypes: new Set<string>(),
			changePatterns: [],
			functionsChanged: [],
			classesChanged: [],
			importsChanged: [],
			configChanges: [],
			testChanges: [],
			documentationChanges: [],
			primaryChangeType: "chore",
			suggestedScope: "",
			changeSummary: "",
		}

		// Analyze file types and paths
		changes.forEach((change) => {
			const ext = path.extname(change.filePath).toLowerCase()
			const fileName = path.basename(change.filePath).toLowerCase()
			const dirPath = path.dirname(change.filePath).toLowerCase()

			analysis.fileTypes.add(ext)

			// Identify file categories
			if (fileName.includes("test") || fileName.includes("spec") || dirPath.includes("test")) {
				analysis.testChanges.push(`${change.status}: ${change.filePath}`)
			} else if (ext === ".md" || fileName === "readme" || dirPath.includes("doc")) {
				analysis.documentationChanges.push(`${change.status}: ${change.filePath}`)
			} else if (
				fileName.includes("config") ||
				ext === ".json" ||
				ext === ".yml" ||
				ext === ".yaml" ||
				fileName.includes("package")
			) {
				analysis.configChanges.push(`${change.status}: ${change.filePath}`)
			}

			// Extract scope from path
			if (!analysis.suggestedScope) {
				const pathParts = change.filePath.split("/")
				if (pathParts.length > 1) {
					// Use the first meaningful directory as scope
					for (const part of pathParts) {
						if (part !== "src" && part !== "lib" && part !== "dist" && part !== ".") {
							analysis.suggestedScope = part
							break
						}
					}
				}
			}
		})

		// Analyze diff content for code patterns
		const diffLines = diff.split("\n")
		let addedLines = 0
		let deletedLines = 0
		let hasNewFunctions = false
		let hasNewClasses = false
		let hasImportChanges = false
		let hasBugFixPatterns = false

		for (const line of diffLines) {
			if (line.startsWith("+")) {
				addedLines++
				const content = line.substring(1).trim()

				// Detect function additions
				if (
					content.match(/^(function|const\s+\w+\s*=|async\s+function|export\s+function|\w+\s*\([^)]*\)\s*{)/)
				) {
					hasNewFunctions = true
					const funcMatch = content.match(
						/(function\s+(\w+)|const\s+(\w+)|async\s+function\s+(\w+)|export\s+function\s+(\w+)|(\w+)\s*\()/,
					)
					if (funcMatch) {
						const funcName = funcMatch[2] || funcMatch[3] || funcMatch[4] || funcMatch[5] || funcMatch[6]
						if (funcName) {
							analysis.functionsChanged.push(`Added: ${funcName}`)
						}
					}
				}

				// Detect class additions
				if (content.match(/^(class\s+\w+|export\s+class\s+\w+)/)) {
					hasNewClasses = true
					const classMatch = content.match(/class\s+(\w+)/)
					if (classMatch) {
						analysis.classesChanged.push(`Added: ${classMatch[1]}`)
					}
				}

				// Detect import changes
				if (content.match(/^(import|export|require)/)) {
					hasImportChanges = true
					analysis.importsChanged.push(`Added: ${content}`)
				}

				// Detect bug fix patterns
				if (content.match(/(fix|bug|error|issue|problem|null|undefined|catch|try)/i)) {
					hasBugFixPatterns = true
				}
			} else if (line.startsWith("-")) {
				deletedLines++
				const content = line.substring(1).trim()

				// Detect function deletions
				if (content.match(/^(function|const\s+\w+\s*=|async\s+function|export\s+function)/)) {
					const funcMatch = content.match(
						/(function\s+(\w+)|const\s+(\w+)|async\s+function\s+(\w+)|export\s+function\s+(\w+))/,
					)
					if (funcMatch) {
						const funcName = funcMatch[2] || funcMatch[3] || funcMatch[4] || funcMatch[5]
						if (funcName) {
							analysis.functionsChanged.push(`Removed: ${funcName}`)
						}
					}
				}

				// Detect import removals
				if (content.match(/^(import|export|require)/)) {
					hasImportChanges = true
					analysis.importsChanged.push(`Removed: ${content}`)
				}
			}
		}

		// Determine primary change type based on analysis
		if (analysis.testChanges.length > 0 && analysis.testChanges.length === changes.length) {
			analysis.primaryChangeType = "test"
		} else if (
			analysis.documentationChanges.length > 0 &&
			analysis.documentationChanges.length === changes.length
		) {
			analysis.primaryChangeType = "docs"
		} else if (analysis.configChanges.length > 0) {
			analysis.primaryChangeType = "build"
		} else if (hasBugFixPatterns && !hasNewFunctions && !hasNewClasses) {
			analysis.primaryChangeType = "fix"
		} else if (hasNewFunctions || hasNewClasses) {
			analysis.primaryChangeType = "feat"
		} else if (addedLines === 0 && deletedLines > 0) {
			analysis.primaryChangeType = "refactor"
		} else if (hasImportChanges && !hasNewFunctions && !hasNewClasses) {
			analysis.primaryChangeType = "refactor"
		}

		// Generate change summary
		const totalChanges = addedLines + deletedLines
		analysis.changeSummary = `${addedLines} additions, ${deletedLines} deletions across ${changes.length} files`

		// Add change patterns
		if (hasNewFunctions) analysis.changePatterns.push("New functions added")
		if (hasNewClasses) analysis.changePatterns.push("New classes added")
		if (hasImportChanges) analysis.changePatterns.push("Import/export changes")
		if (hasBugFixPatterns) analysis.changePatterns.push("Bug fix patterns detected")
		if (totalChanges > 100) analysis.changePatterns.push("Large changeset")

		return analysis
	}

	/**
	 * Gets all context needed for commit message generation
	 */
	public async getCommitContext(changes: GitChange[], options: GitProgressOptions): Promise<string> {
		const { staged } = options
		try {
			// Start building the context with the required sections
			let context = "## Git Context for Commit Message Generation\n\n"

			// Get diff for analysis
			let diff = ""
			try {
				diff = await this.getDiffForChanges(options)
			} catch (error) {
				console.warn("Could not get diff for analysis:", error)
			}

			// Perform code change analysis
			const codeAnalysis = this.analyzeCodeChanges(diff, changes)

			// Add code change analysis section
			context += "### Code Change Analysis\n\n"
			context += `**Primary Change Type:** ${codeAnalysis.primaryChangeType}\n`
			context += `**Suggested Scope:** ${codeAnalysis.suggestedScope || "general"}\n`
			context += `**Change Summary:** ${codeAnalysis.changeSummary}\n\n`

			if (codeAnalysis.changePatterns.length > 0) {
				context += "**Change Patterns:**\n"
				codeAnalysis.changePatterns.forEach((pattern) => {
					context += `- ${pattern}\n`
				})
				context += "\n"
			}

			if (codeAnalysis.functionsChanged.length > 0) {
				context += "**Functions Changed:**\n"
				codeAnalysis.functionsChanged.forEach((func) => {
					context += `- ${func}\n`
				})
				context += "\n"
			}

			if (codeAnalysis.classesChanged.length > 0) {
				context += "**Classes Changed:**\n"
				codeAnalysis.classesChanged.forEach((cls) => {
					context += `- ${cls}\n`
				})
				context += "\n"
			}

			if (codeAnalysis.fileTypes.size > 0) {
				context += "**File Types:** " + Array.from(codeAnalysis.fileTypes).join(", ") + "\n\n"
			}

			// Add full diff - essential for understanding what changed
			if (diff) {
				const changeType = staged ? "Staged" : "Unstaged"
				context += `### Full Diff of ${changeType} Changes\n\`\`\`diff\n` + diff + "\n```\n\n"
			} else {
				const changeType = staged ? "Staged" : "Unstaged"
				context += `### Full Diff of ${changeType} Changes\n\`\`\`diff\n(No diff available)\n\`\`\`\n\n`
			}

			// Add statistical summary - helpful for quick overview
			try {
				const summary = this.getSummary(options)
				context += "### Statistical Summary\n```\n" + summary + "\n```\n\n"
			} catch (error) {
				context += "### Statistical Summary\n```\n(No summary available)\n```\n\n"
			}

			// Add contextual information
			context += "### Repository Context\n\n"

			// Show current branch
			try {
				const currentBranch = this.getCurrentBranch()
				if (currentBranch) {
					context += "**Current branch:** `" + currentBranch.trim() + "`\n\n"
				}
			} catch (error) {
				// Skip if not available
			}

			// Show recent commits for context
			try {
				const recentCommits = this.getRecentCommits()
				if (recentCommits) {
					context += "**Recent commits:**\n```\n" + recentCommits + "\n```\n"
				}
			} catch (error) {
				// Skip if not available
			}

			return context
		} catch (error) {
			console.error("Error generating commit context:", error)
			return "## Error generating commit context\n\nUnable to gather complete context for commit message generation."
		}
	}

	/**
	 * Fallback method to copy commit message to clipboard when Git extension API is unavailable
	 */
	private copyToClipboardFallback(message: string): void {
		try {
			vscode.env.clipboard.writeText(message)
			vscode.window.showInformationMessage(
				"Commit message copied to clipboard. Paste it into the commit message field.",
			)
		} catch (clipboardError) {
			console.error("Error copying to clipboard:", clipboardError)
			throw new Error("Failed to set commit message")
		}
	}

	/**
	 * Converts Git status code to readable text
	 */
	private getChangeStatusFromCode(code: string): string {
		switch (code) {
			case "M":
				return "Modified"
			case "A":
				return "Added"
			case "D":
				return "Deleted"
			case "R":
				return "Renamed"
			case "C":
				return "Copied"
			case "U":
				return "Updated"
			case "?":
				return "Untracked"
			default:
				return "Unknown"
		}
	}

	public dispose() {
		this.ignoreController?.dispose()
	}
}
