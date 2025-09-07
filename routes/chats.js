const auth = require('../middleware/auth')
const Chat = require('../models/chats')
const Message = require('../models/messages')

const express = require('express')
const router = express.Router()

router.get('/', auth, async (req, res) => {
    const userId = req.user._id

    const chats = await Chat.find({participants: userId})
        .populate("participents", "_id username")
        .populate("lastMessage", "sender content createdAt")
        .populate("lastMessage.sender", "username")
        .sort({updatedAt: -1})

    res.json(chats)
})

router.get('/:chatId/messages', auth, async (req, res) => {
    const chatId = req.params.chatId

    let {page = 1, limit = 10} = req.query
    page = parseInt(page)
    limit= parseInt(limit)


    const messages = await Message.find({chatId})
        .populate("sender", "_id username")
        .sort({createdAt: -1})
        .skip((page -1) * limit)
        .limit(limit)
        .lean()
    
    const hasPreviousMessages = messages.length === limit ? true : false

    res.json({messages, hasPreviousMessages, page, limit})

})

// api for creating chat
router.post("/createChat", auth, async (req, res) => {
    const userId = req.user._id
    const receiverId = req.body.receiverId

    if(!receiverId) return res.status(400).json({message: "reciver required!"})

    let chat = await Chat.findOne({participants: {$all: [userId, receiverId], $size: 2}})

    if(!chat){
        chat = new Chat({
            participants: [userId, receiverId]
        })
       await chat.save()
    }
    res.status(201).json(chat)

})

// api for sending messages
router.post("/sendMessages", auth, async(req, res) => {
    const userId = req.user._id
    const {chatId} = req.body
    const {content} = req.body

    if(!content) return res.status(400).json({message: "content(message text) is required"})
    
    const chat = await Chat.findById(chatId)
    if(!chat || !chat.participants.includes(userId)){
        return res.status(403).json({message: "Access Denied"})
    }

    const newMessage = new Message({
        chatId: chat._id,
        sender: userId,
        content
    })

    await newMessage.save()

    chat.lastMessage = newMessage._id
    await chat.save()
    const populateMessage = await Message.findById(newMessage._id).populate(
        "sender",
        "_id username"
      );
    res.status(201).json({newMessage: populateMessage})
})

// for groupChat
router.post("/createGroup", auth, async (req, res) => {
    const userId = req.user._id
    const {participants, groupName} = req.body

    if(!participants) return res.status(400).json({message: "reciver required!"})


     const chat = new Chat({
            participants: [...participants, userId],
            groupName: groupName,
            isGroup: true,
            admins: [userId]
     })
       await chat.save()
    res.status(201).json(chat)

})

module.exports = router