import React from 'react';
import TextPostCard from '../feed/TextPostCard';

export const TextPost = ({ post, isActive, index, interactionProps }) => (
  <TextPostCard
    post={post}
    isActive={isActive}
    index={index}
    interactionProps={interactionProps}
  />
);

export default TextPost;
