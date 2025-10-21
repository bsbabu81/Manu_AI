import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Upload, MessageSquare, FileText, Sparkles, ArrowLeft } from "lucide-react";

// Helper function to combine class names
const cn = (...classes) => classes.filter(Boolean).join(' ');

// --- Style Component to Hide Scrollbar ---
const HideScrollbarStyle = () => (
  <style>{`
    .no-scrollbar::-webkit-scrollbar {
      display: none;
    }
    .no-scrollbar {
      -ms-overflow-style: none;  /* IE and Edge */
      scrollbar-width: none;  /* Firefox */
    }
  `}</style>
);


// --- UI Components (integrated into this file) ---

const Button = React.forwardRef(({ className, variant, size, ...props }, ref) => (
  <button
    className={cn(
      "inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 disabled:pointer-events-none ring-offset-background",
      // Custom variants for this app
      variant === 'ghost' ? "hover:bg-white/10" : "bg-primary text-primary-foreground hover:bg-primary/90",
      size === 'icon' ? "h-10 w-10" : "h-10 py-2 px-4",
      className
    )}
    ref={ref}
    {...props}
  />
));

const Card = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("bg-card text-card-foreground", className)}
    {...props}
  />
));

const CardHeader = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} />
));

const CardTitle = React.forwardRef(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn("font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));

const CardContent = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));

const Input = React.forwardRef(({ className, ...props }, ref) => (
    <input className={cn("flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", className)} ref={ref} {...props} />
));

// --- Main App Component ---

interface ChatMessage {
  type: string;
  message: string;
}

function App() {
  const [screen, setScreen] = useState("welcome");
  const [question, setQuestion] = useState("");
  const [uiChatHistory, setUiChatHistory] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [agentMemory, setAgentMemory] = useState({ chat_history: [], summary: "" });
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [collections, setCollections] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [uiChatHistory, loading]);

  useEffect(() => {
    fetchCollections();
  }, []);

  // --- API FUNCTIONS ---
  
  const fetchCollections = async () => {
    try {
      const res = await axios.get("http://localhost:8001/collections");
      setCollections(res.data.collections || []);
    } catch (e) {
      console.error("Failed to fetch collections", e);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setSelectedFiles(Array.from(e.target.files));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    setUploading(true);
    const form = new FormData();
    selectedFiles.forEach((f) => form.append("files", f));

    try {
      const res = await axios.post("http://localhost:8001/upload", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      console.log("Upload result", res.data);
      await fetchCollections();
      setSelectedFiles([]);
    } catch (err) {
      console.error("Upload failed", err);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    const currentQuestion = question;
    setUiChatHistory((prev) => [...prev, { type: "user", message: currentQuestion }]);
    setQuestion("");
    setLoading(true);

    try {
      const response = await axios.post("http://localhost:8001/query", {
        question: currentQuestion,
        chat_history: agentMemory.chat_history,
        summary: agentMemory.summary,
      });

      const { answer, chat_history, summary } = response.data;
      setUiChatHistory((prev) => [...prev, { type: "ai", message: answer }]);
      setAgentMemory({ chat_history, summary });
    } catch (error) {
      console.error("Error fetching response:", error);
      setUiChatHistory((prev) => [
        ...prev,
        { type: "ai", message: "Sorry, something went wrong." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-white font-sans">
      <HideScrollbarStyle />
      <AnimatePresence mode="wait">
        {screen === "welcome" ? (
          <motion.div
            key="welcome"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.5 }}
            className="w-full h-full flex items-center justify-center p-4"
          >
            <Card className="w-full max-w-2xl bg-white/10 backdrop-blur-xl border-white/20 shadow-2xl rounded-2xl max-h-[95vh] overflow-y-auto no-scrollbar">
              <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 to-cyan-500/10 pointer-events-none" />

              <CardHeader className="relative text-center space-y-4 pb-8">
                <motion.div
                  initial={{ y: -20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.2 }}
                  className="flex justify-center"
                >
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-blue-400 to-cyan-400 flex items-center justify-center shadow-lg">
                    <Sparkles className="w-10 h-10 text-white" />
                  </div>
                </motion.div>

                <motion.div
                  initial={{ y: -20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3 }}
                >
                  <CardTitle className="text-5xl font-bold text-white tracking-tight">
                    Manu_AI
                  </CardTitle>
                  <p className="text-xl text-blue-200 mt-3 font-light">
                    Your Intelligent Maintenance Assistant
                  </p>
                </motion.div>
              </CardHeader>

              <CardContent className="relative space-y-6 pb-8 px-6">
                <motion.div
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.4 }}
                  className="bg-white/5 backdrop-blur-sm rounded-2xl p-6 border border-white/10"
                >
                  <div className="flex items-center gap-3 mb-4">
                    <Upload className="w-5 h-5 text-blue-300" />
                    <h3 className="text-lg font-semibold text-white">Upload Documents</h3>
                  </div>

                  <form onSubmit={handleUpload} className="space-y-4">
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-white/30 rounded-xl p-8 text-center cursor-pointer hover:border-blue-400 hover:bg-white/5 transition-all duration-300"
                    >
                      <FileText className="w-12 h-12 text-blue-300 mx-auto mb-3" />
                      <p className="text-base text-white font-medium mb-1">
                        {selectedFiles.length > 0
                          ? `${selectedFiles.length} file(s) selected`
                          : "Click to upload files"}
                      </p>
                      <p className="text-sm text-blue-200">
                        PDF, DOC, DOCX, TXT supported
                      </p>
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.txt"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {selectedFiles.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        className="space-y-2"
                      >
                        {selectedFiles.map((file, idx) => (
                          <div
                            key={idx}
                            className="bg-white/10 rounded-lg p-3 text-sm text-white flex items-center gap-2"
                          >
                            <FileText className="w-4 h-4 text-blue-300 flex-shrink-0" />
                            <span className="truncate">{file.name}</span>
                          </div>
                        ))}
                      </motion.div>
                    )}

                    <Button
                      type="submit"
                      disabled={uploading || selectedFiles.length === 0}
                      className="w-full bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white text-base font-semibold h-14 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {uploading ? (
                        <span className="flex items-center gap-2">
                          <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          Uploading...
                        </span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <Upload className="w-5 h-5" />
                          Upload Files
                        </span>
                      )}
                    </Button>
                  </form>
                </motion.div>

                {collections && collections.length > 0 && (
                  <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.5 }}
                    className="bg-white/5 backdrop-blur-sm rounded-2xl p-6 border border-white/10"
                  >
                    <h4 className="text-base text-white font-semibold mb-3">Available Collections</h4>
                    <div className="space-y-2 max-h-24 overflow-y-auto no-scrollbar">
                      {collections.map((c) => (
                        <div
                          key={c}
                          className="bg-white/5 rounded-lg px-3 py-2 text-sm text-blue-200 truncate"
                        >
                          {c}
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                <motion.div
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.6 }}
                >
                  <Button
                    onClick={() => setScreen("chat")}
                    className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white text-base font-semibold h-14 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
                  >
                    <MessageSquare className="w-5 h-5 mr-2" />
                    Start Chat
                  </Button>
                </motion.div>
              </CardContent>
            </Card>
          </motion.div>
        ) : (
          <motion.div
            key="chat"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.4 }}
            className="w-full h-full flex flex-col"
          >
            <Card className="bg-transparent h-full flex flex-col overflow-hidden">
              <CardHeader className="border-b border-white/10 bg-black/10 backdrop-blur-sm flex-shrink-0 p-4 z-10">
                <div className="flex items-center justify-between max-w-5xl mx-auto w-full">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-cyan-400 flex items-center justify-center">
                      <Sparkles className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <CardTitle className="text-xl font-bold text-white">
                        Manu_AI Chat
                      </CardTitle>
                       <p className="text-sm text-blue-200 hidden sm:block">Ask me anything about your documents</p>
                    </div>
                  </div>
                  <Button
                    onClick={() => setScreen("welcome")}
                    variant="ghost"
                    className="text-white hover:bg-white/10 text-base"
                  >
                    <ArrowLeft className="w-4 h-4 mr-2 sm:hidden"/>
                    <span className="hidden sm:inline">Back</span>
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="flex-1 flex flex-col p-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto no-scrollbar">
                  <div className="max-w-5xl mx-auto w-full p-6 space-y-6">
                  {uiChatHistory.length === 0 ? (
                    <div className="h-full flex items-center justify-center pt-24">
                      <div className="text-center space-y-4">
                        <MessageSquare className="w-16 h-16 text-blue-300/50 mx-auto" />
                        <p className="text-white/60 text-lg">Start a conversation by typing below</p>
                      </div>
                    </div>
                  ) : (
                    <>
                      {uiChatHistory.map((entry, i) => (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.3 }}
                          className={`flex items-end gap-2 ${
                            entry.type === "user" ? "justify-end" : "justify-start"
                          }`}
                        >
                          {entry.type === 'ai' && <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-cyan-400 flex items-center justify-center flex-shrink-0"><Sparkles className="w-4 h-4 text-white" /></div>}
                          <div
                            className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-5 py-3 shadow-lg ${
                              entry.type === "user"
                                ? "bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-br-none"
                                : "bg-black/20 backdrop-blur-sm text-white border border-white/20 rounded-bl-none"
                            }`}
                          >
                            <p className="text-sm sm:text-base leading-relaxed break-words" style={{ whiteSpace: 'pre-wrap' }}>{entry.message}</p>
                          </div>
                        </motion.div>
                      ))}
                      {loading && (
                        <motion.div
                           initial={{ opacity: 0, y: 10 }}
                           animate={{ opacity: 1, y: 0 }}
                           transition={{ duration: 0.3 }}
                           className="flex items-end gap-2 justify-start"
                        >
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-cyan-400 flex items-center justify-center flex-shrink-0"><Sparkles className="w-4 h-4 text-white" /></div>
                          <div className="bg-black/20 backdrop-blur-sm rounded-2xl px-5 py-4 border border-white/20 rounded-bl-none">
                            <div className="flex space-x-1.5">
                              <div className="w-2 h-2 bg-blue-300 rounded-full animate-bounce" />
                              <div className="w-2 h-2 bg-blue-300 rounded-full animate-bounce [animation-delay:0.1s]" />
                              <div className="w-2 h-2 bg-blue-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                            </div>
                          </div>
                        </motion.div>
                      )}
                      <div ref={chatEndRef} />
                    </>
                  )}
                  </div>
                </div>

                <div className="border-t border-white/10 bg-black/10 backdrop-blur-sm p-4 flex-shrink-0">
                  <form onSubmit={handleSubmit} className="flex items-center gap-3 max-w-5xl mx-auto w-full">
                    <Input
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask a question..."
                      disabled={loading}
                      className="flex-1 bg-white/5 border-white/20 text-white placeholder:text-white/50 text-base rounded-xl px-5 h-14 focus:ring-2 focus:ring-blue-400 focus:border-transparent"
                    />
                    <Button
                      type="submit"
                      disabled={loading || !question.trim()}
                      className="rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white h-14 w-14 flex-shrink-0 shadow-lg hover:shadow-xl transition-all duration-300 disabled:opacity-50"
                      size="icon"
                    >
                      <Send className="w-5 h-5" />
                    </Button>
                  </form>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;

