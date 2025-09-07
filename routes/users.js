const express = require('express')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const User = require('../models/users')
const auth = require('../middleware/auth')
const router = express.Router()

router.post('/', async (req, res) => {
    const {username, email, password} = req.body

    if(!username || !password || !email){
        return res.status(400).json({message: "Missing required Feilds", success: false})
    }

    const user = await User.findOne({
        $or: [{password},{email}]
    })

    if(user){
        return res.status(400).json({
            message: user.username === username ? "username already taken" : "email is already registered", success:false
        })
    }

    const hashedPass = await bcrypt.hash(password, 10)

    const newUser = new User({
        username,
        email,
        password: hashedPass
    })

    await newUser.save()

    const token = generateToken({
        _id: newUser._id,
        username: newUser.username
    })

    res.status(201).json(token)
})

router.post('/login', async(req, res) => {
    const {username, password} = req.body

    if(!username || !password){
        return res.status(400).json({message: "Required Missing Fields", success: false})
    }

    const user = await User.findOne({username})

    if(!user){
       return  res.status(404).json({message: "Invalid credentials", success: false})
    }

    const validatePass = await bcrypt.compare(password, user.password)

    if(!validatePass){
        return res.status(404).json({message: "Invalid credentials", success: false})
    }

    const token = generateToken({
        _id: user._id,
        username: user.username
    })

    res.json(token)
})

router.get('/', auth, async (req, res) => {
    const user = await User.findById(req.user._id).select("-password")

    if(!user){
        return res.status(404).json({success: false, message: "User not found"})
    }

    res.json(user)
})

router.post('/request-password-reset', async(req, res) => {
    const {email} = req.body
    let user = await User.findOne({email: email})
    if(!user) return res.status(404).json({message: "user not found"})
    
    const resetToken = jwt.sign({_id: user._id}, process.env.JWT_KEY, {expiresIn: "1h"})

    user.resetToken = resetToken
    user.resetTokenExpires = Date.now() + 60 * 60 * 1000
    await user.save()

    const subject = "Password Reset for your linkify account"
    const text = `click this to reset your password: https://ourlinkify.com/reset-password?resetToken=${resetToken}`

    sendSMTPEmail(user.email, subject, text)

    res.json({message: "password reset link sent successfully", resetToken: resetToken})
})

router.post('/reset-password', async(req, res) => {
    const {resetToken, newPassword} = req.body

    // verify token
    const decodedUser = jwt.verify(resetToken, process.env.JWT_KEY)
    let user = await User.findById(decodedUser._id)

    if(!user || user.resetToken !== resetToken || user.resetTokenExpires <= Date.now()) {
        return res.status(400).json({message: "Invalid or token expired"})
    }

    user.password = await bcrypt.hash(newPassword, 10)
    user.resetToken = null
    user.resetTokenExpires = null
    await user.save()

    res.json({message: "password reset successfully"})
})

router.post('/:userId/follow', auth, async (req, res) => {
    const userId = req.params.userId
    const currentUserId = req.params._id

    if(userId === currentUserId) return res.status(400).json({message: "you cant't follow yourself"})
    
    const userToFollow = await User.findBtId(userId)
    if(!userToFollow) return res.send(404).json({message: "user not found"})
   
    const currentUser = await User.findBtId(currentUserId)
    if(!currentUser) return res.send(404).json({message: "user not found"})
    
    if(userToFollow.isPrivate){
        //logic for private
        if(userToFollow.followRequests.includes(currentUserId)){
            res.status(400).json({message: "follow request already sent"})
        }else{
            userToFollow.followRequests.push(currentUserId)
            await userToFollow.save()
            return res.json("follow request sent.")
        }
    }else{
        //logic for public
        if(userToFollow.followers.includes(currentUserId)){
            return res.status(400).json({message: "user already follows"})
        }else{
            userToFollow.followers.push(currentUserId)
            currentUser.following.push(userId)
            await userToFollow.save()
            await currentUser.save()
            res.json({message: "user followed successfully"})
        }
    }
})

router.post('/reject-request/:requesterId', auth, async(req, res) => {
    const requesterId = req.params.requesterId
    const currentUserId = req.user._id

    if(requesterId === currentUserId) return res.status(400).json({message: "you cant't follow yourself"})
    
    const requesterUser = await User.findBtId(requesterId)
    if(!requesterUser) return res.send(404).json({message: "user not found"})
       
    const currentUser = await User.findBtId(currentUserId)
    if(!currentUser) return res.send(404).json({message: "user not found"})
        
    if(!currentUser.followRequests.includes(requesterId)){
        return res.status(400).json({message: "No followers found!"})
    }

    const updatedRequests = currentUser.followRequests.filter((id) => id.toString() != requesterId)
    currentUser.followRequests = updatedRequests
    await currentUser.save()

    res.json({message: "follow request reject successfully"})
}) 

router.post('/accept-request/:requesterId', auth, async(req, res) => {
    const requesterId = req.params.requesterId
    const currentUserId = req.user._id

    if(requesterId === currentUserId) return res.status(400).json({message: "you cant't follow yourself"})
    
    const requesterUser = await User.findBtId(requesterId)
    if(!requesterUser) return res.send(404).json({message: "user not found"})
       
    const currentUser = await User.findBtId(currentUserId)
    if(!currentUser) return res.send(404).json({message: "user not found"})
        
    if(!currentUser.followRequests.includes(requesterId)){
        return res.status(400).json({message: "No followers found!"})
    }

    const updatedRequests = currentUser.followRequests.filter((id) => id.toString() != requesterId)
    
    currentUser.followRequests = updatedRequests
    currentUser.followers.push(requesterId)
    requesterUser.following.push(currentUserId)
    await currentUser.save()
    await requesterUser.save()

    res.json({message: "follow request accepted successfully"})
}) 

router.get('/:userId/followers', auth, async (req, res) => {
    const userId = req.params.userId
    const currentUserId = req.user._id

    const user = await User.findById(userId).populate("followers", "_id username")
    if(!user) return res.status(400).json({message: "user not found"})
    
    const currentUser = await User.findById(currentUserId)
    if(!currentUser) return res.status(400).json({message: "user not found"})
   
    if(currentUser.followers.includes(userId) || !user.isPrivate){
        return res.json(user.followers)
    }else{
        return res.status(400).json({message: "can't get followers account is private"})
    }
})

router.get('/:userId/following', auth, async (req, res) => {
    const userId = req.params.userId
    const currentUserId = req.user._id

    const user = await User.findById(userId).populate("following", "_id username")
    if(!user) return res.status(400).json({message: "user not found"})
    
    const currentUser = await User.findById(currentUserId)
    if(!currentUser) return res.status(400).json({message: "user not found"})
   
    if(currentUser.followers.includes(userId) || !user.isPrivate){
        return res.json(user.followers)
    }else{
        return res.status(400).json({message: "can't get following account is private"})
    }
})

router.post('/:userId/unfollow', auth, async (req, res) => {
    const userId = req.params.userId
    const currentUserId = req.user._id

    const userToUnfollow = await User.findById(userId)
    if(!userToUnfollow) return res.status(400).json({message: "user not found"})
    
    const currentUser = await User.findById(currentUserId)
    if(!currentUser) return res.status(400).json({message: "user not found"})
   
    if(!userToUnfollow.followers.includes(currentUserId)){
        return res.status(400).json({message: "user is not available in the followers list"})
    }

    userToUnfollow.followers = userToUnfollow.followers.filter((id) => id.toString() !== currentUserId)
    currentUser.following = currentUser.following.filter((id) => id.toString != userId)

    await userToUnfollow.save()
    await currentUser.save()

    return res.json({message: "user unfollowed succesfully"})
})

const generateToken = (data) => {
    return jwt.sign(data, process.env.JWT_KEY)
}

module.exports = router